import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { resolveAuthoritativeRechargePackage } from "@/lib/payments/intent-validator";
import { recordVerifiedGatewayPayment } from "@/lib/payments/ledger-recorder";
import { executeSelfRechargeFulfillment } from "@/lib/payments/self-recharge";
import { PaymentProviderName, PaymentValidationError } from "@/lib/payments/types";
import { handleMasterCashfreeWebhookHttp } from "@/lib/payments/webhook-processor";
import { logSystemEvent } from "@/lib/system-logger";

function extractWebhookRoutingHints(
  provider: PaymentProviderName,
  rawBody: string
): { orderId: string; customerDocId: string } {
  try {
    const parsed = JSON.parse(rawBody);
    if (provider === "cashfree") {
      return {
        orderId: String(parsed?.data?.order?.order_id || "").trim(),
        customerDocId: String(parsed?.data?.order?.order_tags?.customerDocId || "").trim(),
      };
    }
    const payEntity = parsed?.payload?.payment?.entity;
    return {
      orderId: String(payEntity?.order_id || "").trim(),
      customerDocId: String(payEntity?.notes?.customerDocId || "").trim(),
    };
  } catch {
    return { orderId: "", customerDocId: "" };
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider } = await context.params;
    const normalized = (provider || "").trim().toLowerCase();

    if (normalized !== "cashfree" && normalized !== "razorpay") {
      return NextResponse.json({ error: "Unknown payment provider." }, { status: 400 });
    }

    const adminDb = getAdminDb();
    const providerName = normalized as PaymentProviderName;
    const rawBody = await req.text();
    const hints = extractWebhookRoutingHints(providerName, rawBody);

    let adminId = "";
    let intentData: Record<string, any> | null = null;
    if (hints.orderId) {
      const intentSnap = await adminDb
        .collection("payment_intents")
        .doc(hints.orderId)
        .get()
        .catch(() => null);
      if (intentSnap?.exists) {
        intentData = intentSnap.data() || null;
        adminId = String(intentData?.adminId || "").trim();
      }
    }

    // Route Easy Split orders and non-order Master events (VENDOR_*, REFUND_*) to fast master handler
    if (
      providerName === "cashfree" &&
      (intentData?.splitMode === "easy_split" || (!hints.orderId && !hints.customerDocId))
    ) {
      const forwarded = new NextRequest(req.url, {
        method: "POST",
        headers: req.headers,
        body: rawBody,
      });
      return handleMasterCashfreeWebhookHttp(forwarded);
    }
    if (!adminId && hints.customerDocId) {
      const custSnap = await adminDb
        .collection("customers")
        .doc(hints.customerDocId)
        .get()
        .catch(() => null);
      if (custSnap?.exists) {
        const cd = custSnap.data() || {};
        adminId = String(cd.adminId || cd.userId || "").trim();
      }
    }

    const gateway = await PaymentGatewayFactory.getGatewayForTenant(adminId, providerName);
    const verified = await gateway.verifyAndParseWebhook(rawBody, req.headers);

    if (!verified) {
      return NextResponse.json({ received: true, ignored: true });
    }

    const result = await recordVerifiedGatewayPayment({
      ...verified,
      source: "webhook",
    });

    // If checkout browser tab closed before /api/payments/verify ran, still trigger NXT auto-recharge
    if (!intentData && verified.orderId) {
      const intentSnap = await adminDb
        .collection("payment_intents")
        .doc(verified.orderId)
        .get()
        .catch(() => null);
      if (intentSnap?.exists) intentData = intentSnap.data() || null;
    }

    const packageId = resolveAuthoritativeRechargePackage(intentData, verified.customerDocId);
    if (packageId) {
      try {
        const nxtOutcome = await executeSelfRechargeFulfillment({
          paymentDocId: result.paymentDocId,
          customerDocId: verified.customerDocId,
          packageId,
          amountPaid: result.amountPaid,
        });
        if (!nxtOutcome.nxtActivated) {
          await logSystemEvent({
            level: "critical",
            category: "webhook",
            source: `/api/payments/webhook/${providerName}`,
            message: `Webhook payment ₹${result.amountPaid} captured; NXT pending: ${nxtOutcome.nxtMessage}`,
            adminId,
            customerId: verified.customerDocId,
            orderId: verified.orderId,
            paymentId: verified.paymentId,
          });
        }
        return NextResponse.json({ received: true, ...result, ...nxtOutcome });
      } catch (nxtErr: any) {
        console.error("Webhook self-recharge fulfillment failed safely:", nxtErr);
        await logSystemEvent({
          level: "critical",
          category: "webhook",
          source: `/api/payments/webhook/${providerName}`,
          message: `Webhook captured payment ₹${result.amountPaid} but fulfillment threw: ${nxtErr?.message || nxtErr}`,
          adminId,
          customerId: verified.customerDocId,
          orderId: verified.orderId,
          paymentId: verified.paymentId,
        });
        return NextResponse.json({
          received: true,
          ...result,
          nxtActivated: false,
          nxtMessage: nxtErr?.message || "Payment recorded; NXT pending.",
        });
      }
    }

    return NextResponse.json({ received: true, ...result });
  } catch (err: any) {
    const isSigErr = err instanceof PaymentValidationError && err.statusCode === 400;
    await logSystemEvent({
      level: isSigErr ? "warn" : "error",
      category: isSigErr ? "security" : "webhook",
      source: "/api/payments/webhook",
      message: err?.message || "Webhook processing failed.",
    });
    if (err instanceof PaymentValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("payments/webhook error:", err);
    return NextResponse.json(
      { error: err?.message || "Webhook processing failed." },
      { status: 500 }
    );
  }
}
