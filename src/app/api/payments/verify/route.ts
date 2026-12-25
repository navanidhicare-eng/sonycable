import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { resolveAuthoritativeRechargePackage } from "@/lib/payments/intent-validator";
import { recordVerifiedGatewayPayment } from "@/lib/payments/ledger-recorder";
import { reconcileEasySplitOrder } from "@/lib/payments/reconcile-order";
import { executeSelfRechargeFulfillment } from "@/lib/payments/self-recharge";
import { PaymentProviderName, PaymentValidationError } from "@/lib/payments/types";
import { logSystemEvent } from "@/lib/system-logger";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const providerRaw = (body?.provider || "").toString().trim().toLowerCase();
    const customerDocId = (body?.customerDocId || "").toString().trim();
    const orderIdRaw = String(body?.orderId || body?.razorpay_order_id || "").trim();

    if (!customerDocId) {
      return NextResponse.json({ error: "Customer ID is required." }, { status: 400 });
    }

    const adminDb = getAdminDb();

    // Easy Split orders use master Cashfree keys + monotonic state machine
    if (orderIdRaw) {
      const preIntentSnap = await adminDb
        .collection("payment_intents")
        .doc(orderIdRaw)
        .get()
        .catch(() => null);
      if (
        preIntentSnap?.exists &&
        preIntentSnap.data()?.splitMode === "easy_split" &&
        String(preIntentSnap.data()?.customerDocId || "") === customerDocId
      ) {
        const outcome = await reconcileEasySplitOrder(orderIdRaw, "checkout_verify");
        if (outcome.status === "FAILED") {
          return NextResponse.json(
            { error: "Order payment was cancelled or expired." },
            { status: 400 }
          );
        }
        if (outcome.status !== "PAID" && outcome.status !== "SETTLED") {
          return NextResponse.json(
            { error: `Order payment status is "${outcome.status}".` },
            { status: 400 }
          );
        }
        return NextResponse.json({
          success: true,
          provider: "cashfree",
          paymentId: outcome.paymentId,
          orderId: outcome.orderId,
          alreadyRecorded: outcome.alreadyPaid,
          newBalance: outcome.newBalance,
          amountPaid: outcome.amountPaid,
          customerPlatformFee: outcome.customerPlatformFee ?? 0,
          grossAmount: outcome.grossAmount ?? outcome.amountPaid,
          nxtActivated: outcome.nxtActivated,
          nxtQueued: outcome.nxtQueued,
          nxtMessage: outcome.nxtMessage,
          validity: outcome.validity,
        });
      }
    }

    const custSnap = await adminDb.collection("customers").doc(customerDocId).get();
    const custData = custSnap.data();
    const adminId = custSnap.exists
      ? String(custData?.adminId || custData?.userId || "")
      : "";
    const preferred =
      providerRaw === "cashfree" || providerRaw === "razorpay"
        ? (providerRaw as PaymentProviderName)
        : undefined;
    const gateway = await PaymentGatewayFactory.getGatewayForTenant(adminId, preferred);

    const verified = await gateway.verifyPayment({
      orderId: body?.orderId || body?.razorpay_order_id,
      paymentId: body?.paymentId || body?.razorpay_payment_id,
      signature: body?.signature || body?.razorpay_signature,
      customerDocId,
    });

    const result = await recordVerifiedGatewayPayment({
      ...verified,
      source: "checkout_verify",
    });

    // Authoritative server payment_intent check (prevents URL/body package tampering)
    let effectivePackageId = "";
    if (verified.orderId) {
      const intentSnap = await adminDb
        .collection("payment_intents")
        .doc(verified.orderId)
        .get()
        .catch(() => null);
      if (intentSnap?.exists) {
        effectivePackageId = resolveAuthoritativeRechargePackage(
          intentSnap.data(),
          verified.customerDocId
        );
      }
    }

    if (effectivePackageId) {
      const nxtOutcome = await executeSelfRechargeFulfillment({
        paymentDocId: result.paymentDocId,
        customerDocId: verified.customerDocId,
        packageId: effectivePackageId,
        amountPaid: result.amountPaid,
      });

      if (!nxtOutcome.nxtActivated) {
        await logSystemEvent({
          level: "critical",
          category: "nxt",
          source: "/api/payments/verify",
          message: `Payment ₹${result.amountPaid} captured but NXT activation failed: ${nxtOutcome.nxtMessage}`,
          adminId,
          customerId: verified.customerDocId,
          orderId: verified.orderId,
          paymentId: verified.paymentId,
          metadata: { provider: verified.provider, packageId: effectivePackageId },
        });
      }

      return NextResponse.json({
        success: true,
        provider: verified.provider,
        paymentId: verified.paymentId,
        orderId: verified.orderId,
        ...result,
        newBalance: nxtOutcome.finalBalance,
        nxtActivated: nxtOutcome.nxtActivated,
        nxtMessage: nxtOutcome.nxtMessage,
        validity: nxtOutcome.validity,
      });
    }

    return NextResponse.json({
      success: true,
      provider: verified.provider,
      paymentId: verified.paymentId,
      orderId: verified.orderId,
      ...result,
    });
  } catch (err: any) {
    await logSystemEvent({
      level: err instanceof PaymentValidationError && err.statusCode < 500 ? "warn" : "error",
      category: "payment",
      source: "/api/payments/verify",
      message: err?.message || "Payment verification failed.",
    });
    if (err instanceof PaymentValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("payments/verify error:", err);
    return NextResponse.json(
      { error: err?.message || "Payment verification failed." },
      { status: 500 }
    );
  }
}
