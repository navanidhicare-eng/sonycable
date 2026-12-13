import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { PaymentValidationError } from "@/lib/payments/types";
import { resolveSaasPlan } from "@/lib/saas-plans";
import { fetchLiveSaasPlansServer } from "@/lib/saas-plans-server";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const tenantId = (body?.tenantId || "").toString().trim();
    const livePlans = await fetchLiveSaasPlansServer();
    const plan = resolveSaasPlan(body?.planId?.toString(), livePlans);

    if (!tenantId) {
      return NextResponse.json({ error: "Missing tenantId." }, { status: 400 });
    }

    const adminDb = getAdminDb();
    const tenantSnap = await adminDb.collection("tenants").doc(tenantId).get();
    if (!tenantSnap.exists) {
      return NextResponse.json({ error: "Operator account not found." }, { status: 404 });
    }

    const tData = tenantSnap.data() || {};
    const origin =
      req.headers.get("origin") ||
      process.env.NEXT_PUBLIC_APP_URL ||
      "https://cablekhata.navanidhi.org";

    const gateway = PaymentGatewayFactory.getActiveGateway();
    const order = await gateway.createOrder({
      customerDocId: tenantId,
      customerCode: tenantId,
      customerName: (tData.ownerName || tData.businessName || "Operator").toString(),
      customerMobile: (tData.helpline || tData.mobile || "9010737882").toString(),
      amountInRupees: plan.priceInRupees,
      returnBaseUrl: origin,
      returnPath: `/subscribe?tenantId=${encodeURIComponent(tenantId)}&plan=${encodeURIComponent(plan.id)}`,
    });

    if (order.orderId) {
      await adminDb.collection("payment_intents").doc(order.orderId).set({
        mode: "saas",
        tenantId,
        planId: plan.id,
        expectedAmount: plan.priceInRupees,
        durationDays: plan.durationDays,
        createdAt: AdminTimestamp.now(),
      });
    }

    return NextResponse.json({
      ...order,
      planId: plan.id,
      durationDays: plan.durationDays,
      businessName: (tData.businessName || "CableKhata").toString(),
    });
  } catch (err: any) {
    if (err instanceof PaymentValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("SaaS create-order error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to initialize subscription payment." },
      { status: 500 }
    );
  }
}
