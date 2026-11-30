import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";
import { getRazorpayClient, getRazorpayCredentials } from "@/lib/razorpay-server";

const MIN_AMOUNT = 1;
const MAX_AMOUNT = 50000;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const customerDocId = (body?.customerDocId || "").toString().trim();
    const rawAmount = Number(body?.amount);

    if (!customerDocId) {
      return NextResponse.json({ error: "Customer ID is required." }, { status: 400 });
    }

    if (!Number.isFinite(rawAmount) || rawAmount < MIN_AMOUNT || rawAmount > MAX_AMOUNT) {
      return NextResponse.json(
        { error: `Amount must be between ₹${MIN_AMOUNT} and ₹${MAX_AMOUNT} (min 100 paise).` },
        { status: 400 }
      );
    }

    // Verify customer exists in Firestore before creating any Razorpay order
    const custSnap = await getDoc(doc(db, "customers", customerDocId));
    if (!custSnap.exists()) {
      return NextResponse.json({ error: "Customer account not found." }, { status: 404 });
    }

    const custData = custSnap.data();
    const amountInPaise = Math.round(rawAmount * 100);
    const { keyId } = getRazorpayCredentials();
    const razorpay = getRazorpayClient();

    const order = await razorpay.orders.create({
      amount: amountInPaise,
      currency: "INR",
      receipt: `sony_${customerDocId.slice(0, 12)}_${Date.now()}`.slice(0, 40),
      notes: {
        customerDocId,
        customerId: (custData.customerId || customerDocId).toString(),
        customerName: (custData.name || "Customer").toString(),
      },
    });

    return NextResponse.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
    });
  } catch (err: any) {
    console.error("create-order exception:", err);
    const statusCode = err?.statusCode === 401 ? 401 : 500;
    return NextResponse.json(
      { error: err?.error?.description || err?.message || "Failed to initialize payment order." },
      { status: statusCode }
    );
  }
}
