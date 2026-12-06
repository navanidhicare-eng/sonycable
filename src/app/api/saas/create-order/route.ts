import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { PaymentValidationError } from "@/lib/payments/types";
import { fetchLiveSaasPlans, resolveSaasPlan } from "@/lib/saas-plans";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const tenantId = (body?.tenantId || "").toString().trim();
    const livePlans = await fetchLiveSaasPlans();
    const plan = resolveSaasPlan(body?.planId?.toString(), livePlans);

    if (!tenantId) {
      return NextResponse.json(
        { error: "Missing tenantId." },
        { status: 400 }
      );
    }

    const tenantSnap = await getDoc(doc(db, "tenants", tenantId));
    if (!tenantSnap.exists()) {
      return NextResponse.json(
        { error: "Operator account not found." },
        { status: 404 }
      );
    }

    const tData = tenantSnap.data();
    const origin =
      req.headers.get("origin") ||
      process.env.NEXT_PUBLIC_APP_URL ||
      "https://sony.navanidhi.org";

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
