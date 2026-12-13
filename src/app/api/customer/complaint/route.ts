import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { extractCustomerToken, verifyCustomerToken } from "@/lib/crypto/customer-token";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logSystemEvent } from "@/lib/system-logger";

const ALLOWED_ISSUES = ["No Signal", "Wire Cut", "Box Issue", "Billing", "Other"];

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const customerDocId = String(body?.customerDocId || "").trim();
    const issueRaw = String(body?.issue || "").trim();
    const notes = String(body?.notes || "").trim().slice(0, 300);

    if (!customerDocId || !issueRaw) {
      return NextResponse.json({ error: "Customer ID and issue are required." }, { status: 400 });
    }

    const rawToken = extractCustomerToken(req, body?.actionToken);
    const verifiedToken = verifyCustomerToken(rawToken, customerDocId, ["portal", "action"]);
    if (!verifiedToken) {
      if (rawToken) {
        await logSystemEvent({
          level: "warn",
          category: "security",
          source: "/api/customer/complaint",
          message: `Invalid complaint session token for customerDocId="${customerDocId}"`,
          customerId: customerDocId,
        });
      }
      return NextResponse.json(
        { error: "Session expired or invalid. Please reload the customer portal and try again." },
        { status: 401 }
      );
    }

    const ip = getClientIp(req);
    const custLimit = checkRateLimit(`complaint_cust:${customerDocId}`, 3, 24 * 60 * 60 * 1000);
    const ipLimit = checkRateLimit(`complaint_ip:${ip}`, 10, 60 * 60 * 1000);
    if (!custLimit.allowed || !ipLimit.allowed) {
      return NextResponse.json(
        { error: "Too many complaint submissions. Please contact your operator helpline directly." },
        { status: 429 }
      );
    }

    const adminDb = getAdminDb();
    const custSnap = await adminDb.collection("customers").doc(customerDocId).get();
    if (!custSnap.exists) {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }

    const custData = custSnap.data() || {};
    const adminId = String(custData.adminId || custData.userId || "");
    const issue = ALLOWED_ISSUES.includes(issueRaw) ? issueRaw : "Other";
    const description = notes ? `${issue}: ${notes}` : issue;

    const docRef = await adminDb.collection("complaints").add({
      customerId: customerDocId,
      customerCode: String(custData.customerId || customerDocId),
      customerName: String(custData.name || "Customer"),
      customerMobile: String(custData.mobile || ""),
      area: String(custData.area || ""),
      stbId: String(custData.stbId || ""),
      issue,
      description,
      status: "Pending",
      source: "customer_app",
      adminId,
      createdAt: AdminTimestamp.now(),
      updatedAt: AdminTimestamp.now(),
    });

    return NextResponse.json({ success: true, complaintId: docRef.id });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to submit complaint." },
      { status: 500 }
    );
  }
}
