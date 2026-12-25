import { NextRequest, NextResponse } from "next/server";
import {
  extractCustomerToken,
  isHighEntropyDocId,
  verifyCustomerToken,
} from "@/lib/crypto/customer-token";
import { getAdminDb } from "@/lib/firebase-admin";
import { logSystemEvent } from "@/lib/system-logger";

function toIsoDate(val: any): string {
  if (!val) return new Date().toISOString();
  if (typeof val.toDate === "function") return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  const parsed = new Date(val);
  return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id")?.trim() || "";
    if (!id || id === "placeholder" || id.length > 128) {
      return NextResponse.json({ error: "Customer ID is required." }, { status: 400 });
    }

    const rawToken = extractCustomerToken(req);
    const verifiedToken = verifyCustomerToken(rawToken, id, ["portal", "action"]);

    if (!verifiedToken && !isHighEntropyDocId(id)) {
      if (rawToken) {
        await logSystemEvent({
          level: "warn",
          category: "security",
          source: "/api/customer/passbook",
          message: `Invalid or tampered passbook token for id="${id}"`,
          customerId: id,
        });
      }
      return NextResponse.json(
        { error: "Verification required. Please open your passbook from the Customer App." },
        { status: 401 }
      );
    }

    const adminDb = getAdminDb();
    const custSnap = await adminDb.collection("customers").doc(id).get();

    if (!custSnap.exists) {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }

    const custData = custSnap.data() || {};
    const docId = custSnap.id;
    const displayCid = String(custData.customerId || "").trim();
    const idCandidates = displayCid && displayCid !== docId ? [docId, displayCid] : [docId];

    const [paymentsSnap, rechargesSnap] = await Promise.all([
      adminDb.collection("payments").where("customerId", "in", idCandidates).limit(100).get(),
      adminDb.collection("recharges").where("customerId", "in", idCandidates).limit(100).get(),
    ]);

    const payments = paymentsSnap.docs.map((d) => {
      const p = d.data() || {};
      return {
        id: d.id,
        date: toIsoDate(p.collectionDate ?? p.createdAt),
        description: p.description || `Payment via ${p.method || p.paymentMethod || "Cash"}`,
        amount: Number(p.amount ?? 0),
        method: String(p.method || p.paymentMethod || "Cash"),
        type: "Payment",
      };
    });

    const recharges = rechargesSnap.docs.map((d) => {
      const r = d.data() || {};
      const isExtra =
        Boolean(r.isExtraDue) ||
        Boolean(r.packageName && String(r.packageName).toLowerCase().includes("service charge"));
      const pkgName = String(r.packageName || "Package");
      const description = isExtra
        ? pkgName || "Extra Service Charge"
        : pkgName.startsWith("Recharge")
          ? pkgName
          : `Recharge - ${pkgName}`;
      return {
        id: d.id,
        date: toIsoDate(r.rechargeDate ?? r.createdAt),
        description,
        amount: Number(r.amount ?? 0),
        packageName: pkgName,
        status: r.paymentReceived ? "Paid" : "Unpaid",
        type: "Recharge",
        isExtraDue: isExtra,
      };
    });

    return NextResponse.json({
      customer: {
        id: docId,
        name: String(custData.name || "Customer"),
        customerId: displayCid || docId,
        mobile: "", // Avoid leaking PII on public passbook route
        stbId: String(custData.stbId || ""),
        area: String(custData.area || ""),
        balanceAmount: Number(custData.balanceAmount ?? 0),
        customerType: String(custData.customerType || "CABLE"),
      },
      payments,
      recharges,
    });
  } catch (err: any) {
    console.error("customer/passbook error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to load passbook." },
      { status: 500 }
    );
  }
}
