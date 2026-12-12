import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { recordVerifiedGatewayPayment } from "@/lib/payments/ledger-recorder";
import { executeSelfRechargeFulfillment } from "@/lib/payments/self-recharge";
import { PaymentProviderName, PaymentValidationError } from "@/lib/payments/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const providerRaw = (body?.provider || "").toString().trim().toLowerCase();
    const customerDocId = (body?.customerDocId || "").toString().trim();
    const requestedPkgId = (body?.packageId || "").toString().trim();
    const requestedMode = body?.mode === "recharge" ? "recharge" : "";

    if (!customerDocId) {
      return NextResponse.json({ error: "Customer ID is required." }, { status: 400 });
    }

    const custSnap = await getDoc(doc(db, "customers", customerDocId));
    const adminId = custSnap.exists()
      ? String(custSnap.data()?.adminId || custSnap.data()?.userId || "")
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

    // Check authoritative server payment_intent if present (prevents URL param tampering)
    let effectivePackageId = requestedMode === "recharge" ? requestedPkgId : "";
    if (verified.orderId) {
      const intentSnap = await getDoc(doc(db, "payment_intents", verified.orderId)).catch(() => null);
      if (intentSnap?.exists()) {
        const intentData = intentSnap.data();
        if (intentData.mode === "recharge" && intentData.packageId) {
          effectivePackageId = String(intentData.packageId);
        }
      }
    }

    if (effectivePackageId) {
      const nxtOutcome = await executeSelfRechargeFulfillment({
        paymentDocId: result.paymentDocId,
        customerDocId: verified.customerDocId,
        packageId: effectivePackageId,
        amountPaid: result.amountPaid,
      });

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
