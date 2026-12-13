import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { validateSaasPaymentMatch } from "@/lib/payments/intent-validator";
import { PaymentProviderName, PaymentValidationError } from "@/lib/payments/types";
import { resolveSaasPlan } from "@/lib/saas-plans";
import { fetchLiveSaasPlansServer } from "@/lib/saas-plans-server";
import { logSystemEvent } from "@/lib/system-logger";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const provider = (body?.provider || process.env.PAYMENT_GATEWAY || "cashfree")
      .toString()
      .trim()
      .toLowerCase() as PaymentProviderName;
    const tenantId = (body?.tenantId || "").toString().trim();
    const orderId = (body?.orderId || "").toString().trim();
    const paymentId = (body?.paymentId || "").toString().trim();
    const signature = (body?.signature || "").toString().trim();
    const livePlans = await fetchLiveSaasPlansServer();
    const plan = resolveSaasPlan(body?.planId?.toString(), livePlans);

    if (!tenantId || !orderId) {
      return NextResponse.json({ error: "Missing tenantId or orderId." }, { status: 400 });
    }

    const adminDb = getAdminDb();
    const gateway = PaymentGatewayFactory.getGateway(provider);
    const verified = await gateway.verifyPayment({
      orderId,
      paymentId,
      signature,
      customerDocId: tenantId,
    });

    const intentSnap = await adminDb
      .collection("payment_intents")
      .doc(verified.orderId)
      .get()
      .catch(() => null);
    const intentData = intentSnap?.exists ? intentSnap.data() || null : null;
    const effectivePlan = intentData?.planId
      ? resolveSaasPlan(String(intentData.planId), livePlans)
      : plan;

    const validatedSaas = validateSaasPaymentMatch({
      intentData,
      tenantId,
      planId: effectivePlan.id,
      planPriceInRupees: effectivePlan.priceInRupees,
      planDurationDays: effectivePlan.durationDays,
      verifiedAmountInRupees: verified.amountInRupees,
      verifiedCustomerDocId: verified.customerDocId,
    });

    const safePayId = verified.paymentId.replace(/[^a-zA-Z0-9_-]/g, "");
    const saasPaymentRef = adminDb.collection("saas_payments").doc(`saas_${safePayId}`);
    const tenantRef = adminDb.collection("tenants").doc(tenantId);

    const result = await adminDb.runTransaction(async (tx) => {
      const existing = await tx.get(saasPaymentRef);
      const tenantSnap = await tx.get(tenantRef);
      if (!tenantSnap.exists) {
        throw new PaymentValidationError("Operator tenant record not found.", 404);
      }

      const tData = tenantSnap.data() || {};
      const now = new Date();
      const currentValid =
        tData.validUntil && typeof tData.validUntil.toDate === "function"
          ? (tData.validUntil.toDate() as Date)
          : tData.trialEndsAt && typeof tData.trialEndsAt.toDate === "function"
            ? (tData.trialEndsAt.toDate() as Date)
            : now;

      if (existing.exists) {
        return {
          alreadyRecorded: true,
          validUntil: currentValid.toISOString(),
          paymentId: verified.paymentId,
          amountPaid: verified.amountInRupees,
        };
      }

      const baseDate = currentValid > now ? currentValid : now;
      const nextValidUntil = new Date(
        baseDate.getTime() + validatedSaas.authoritativeDurationDays * 24 * 60 * 60 * 1000
      );

      tx.update(tenantRef, {
        status: "active",
        plan: "pro",
        lastPlanId: validatedSaas.authoritativePlanId,
        validUntil: AdminTimestamp.fromDate(nextValidUntil),
        updatedAt: AdminTimestamp.now(),
      });

      tx.set(saasPaymentRef, {
        tenantId,
        businessName: (tData.businessName || "CableKhata").toString(),
        ownerEmail: (tData.ownerEmail || "").toString(),
        planId: validatedSaas.authoritativePlanId,
        durationDays: validatedSaas.authoritativeDurationDays,
        amount: verified.amountInRupees,
        provider: verified.provider,
        orderId: verified.orderId,
        paymentId: verified.paymentId,
        method: verified.method,
        createdAt: AdminTimestamp.now(),
      });

      return {
        alreadyRecorded: false,
        validUntil: nextValidUntil.toISOString(),
        paymentId: verified.paymentId,
        amountPaid: verified.amountInRupees,
      };
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    const isSecurityMismatch =
      err instanceof PaymentValidationError && (err.statusCode === 403 || err.statusCode === 400);
    await logSystemEvent({
      level: isSecurityMismatch ? "warn" : "error",
      category: isSecurityMismatch ? "security" : "saas",
      source: "/api/saas/verify",
      message: err?.message || "SaaS payment verification failed.",
    });
    if (err instanceof PaymentValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("SaaS verify error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to verify subscription payment." },
      { status: 500 }
    );
  }
}
