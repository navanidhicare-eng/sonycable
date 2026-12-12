import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { addDoc, collection, doc, getDoc, Timestamp } from "firebase/firestore";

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

    const custSnap = await getDoc(doc(db, "customers", customerDocId));
    if (!custSnap.exists()) {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }

    const custData = custSnap.data();
    const adminId = String(custData.adminId || custData.userId || "");
    const issue = ALLOWED_ISSUES.includes(issueRaw) ? issueRaw : "Other";
    const description = notes ? `${issue}: ${notes}` : issue;

    const docRef = await addDoc(collection(db, "complaints"), {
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
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    return NextResponse.json({ success: true, complaintId: docRef.id });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to submit complaint." },
      { status: 500 }
    );
  }
}
