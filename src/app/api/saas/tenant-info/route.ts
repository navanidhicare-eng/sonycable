import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { fetchLiveSaasPlansServer } from "@/lib/saas-plans-server";

export async function GET(req: NextRequest) {
  try {
    const tenantId = req.nextUrl.searchParams.get("tenantId")?.trim() || "";
    if (!tenantId || tenantId.length > 128) {
      return NextResponse.json({ error: "Missing tenantId." }, { status: 400 });
    }

    const adminDb = getAdminDb();
    const [plans, snap] = await Promise.all([
      fetchLiveSaasPlansServer(),
      adminDb.collection("tenants").doc(tenantId).get(),
    ]);

    if (!snap.exists) {
      return NextResponse.json({ error: "Operator account not found." }, { status: 404 });
    }

    const d = snap.data() || {};
    const rawDate = d.validUntil || d.trialEndsAt;
    const validUntil =
      rawDate && typeof rawDate.toDate === "function" ? rawDate.toDate().toISOString() : null;

    return NextResponse.json({
      plans,
      tenant: {
        id: snap.id,
        businessName: String(d.businessName || "CableKhata Operator"),
        ownerName: String(d.ownerName || "Operator"),
        ownerEmail: "",
        status: String(d.status || "trial"),
        validUntil,
      },
    });
  } catch (err: any) {
    console.error("saas/tenant-info error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to load subscription account." },
      { status: 500 }
    );
  }
}
