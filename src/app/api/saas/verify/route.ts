import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { doc, runTransaction, Timestamp } from "firebase/firestore";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { PaymentProviderName, PaymentValidationError } from "@/lib/payments/types";
import { fetchLiveSaasPlans, resolveSaasPlan } from "@/lib/saas-plans";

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
    const livePlans = await fetchLiveSaasPlans();
    const plan = resolveSaasPlan(body?.planId?.toString(), livePlans);

    if (!tenantId || !orderId) {
      return NextResponse.json(
        { error: "Missing tenantId or orderId." },
        { status: 400 }
      );
    }

    const gateway = PaymentGatewayFactory.getGateway(provider);
    const verified = await gateway.verifyPayment({
      orderId,
      paymentId,
      signature,
      customerDocId: tenantId,
    });

    const safePayId = verified.paymentId.replace(/[^a-zA-Z0-9_-]/g, "");
    const saasPaymentRef = doc(db, "saas_payments", `saas_${safePayId}`);
    const tenantRef = doc(db, "tenants", tenantId);

    const result = await runTransaction(db, async (tx) => {
      const existing = await tx.get(saasPaymentRef);
      const tenantSnap = await tx.get(tenantRef);
      if (!tenantSnap.exists()) {
        throw new PaymentValidationError("Operator tenant record not found.", 404);
      }

      const tData = tenantSnap.data();
      const now = new Date();
      const currentValid =
        tData.validUntil && typeof tData.validUntil.toDate === "function"
          ? (tData.validUntil.toDate() as Date)
          : tData.trialEndsAt && typeof tData.trialEndsAt.toDate === "function"
          ? (tData.trialEndsAt.toDate() as Date)
          : now;

      if (existing.exists()) {
        return {
          alreadyRecorded: true,
          validUntil: currentValid.toISOString(),
          paymentId: verified.paymentId,
          amountPaid: verified.amountInRupees,
        };
      }

      const baseDate = currentValid > now ? currentValid : now;
      const nextValidUntil = new Date(
        baseDate.getTime() + plan.durationDays * 24 * 60 * 60 * 1000
      );

      tx.update(tenantRef, {
        status: "active",
        plan: "pro",
        lastPlanId: plan.id,
        validUntil: Timestamp.fromDate(nextValidUntil),
        updatedAt: Timestamp.now(),
      });

      tx.set(saasPaymentRef, {
        tenantId,
        businessName: (tData.businessName || "CableKhata").toString(),
        ownerEmail: (tData.ownerEmail || "").toString(),
        planId: plan.id,
        durationDays: plan.durationDays,
        amount: verified.amountInRupees,
        provider: verified.provider,
        orderId: verified.orderId,
        paymentId: verified.paymentId,
        method: verified.method,
        createdAt: Timestamp.now(),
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
