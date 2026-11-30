import { NextRequest, NextResponse } from "next/server";
import {
  getRazorpayAuthHeader,
  getRazorpayCredentials,
  recordVerifiedRazorpayPayment,
  verifyHmacSignature,
} from "@/lib/razorpay-server";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const razorpay_order_id = (body?.razorpay_order_id || "").toString().trim();
    const razorpay_payment_id = (body?.razorpay_payment_id || "").toString().trim();
    const razorpay_signature = (body?.razorpay_signature || "").toString().trim();
    const customerDocId = (body?.customerDocId || "").toString().trim();

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !customerDocId) {
      return NextResponse.json({ error: "Missing verification parameters." }, { status: 400 });
    }

    const { keySecret } = getRazorpayCredentials();
    const isValid = verifyHmacSignature(
      `${razorpay_order_id}|${razorpay_payment_id}`,
      razorpay_signature,
      keySecret
    );

    if (!isValid) {
      return NextResponse.json({ error: "Invalid payment signature." }, { status: 400 });
    }

    // Fetch authoritative payment details from Razorpay so amount cannot be spoofed
    const payRes = await fetch(`https://api.razorpay.com/v1/payments/${razorpay_payment_id}`, {
      headers: { Authorization: getRazorpayAuthHeader() },
    });
    const payData = await payRes.json();

    if (!payRes.ok || !payData?.id) {
      return NextResponse.json({ error: "Could not verify payment with Razorpay." }, { status: 502 });
    }

    if (payData.status !== "captured" && payData.status !== "authorized") {
      return NextResponse.json(
        { error: `Payment is in "${payData.status}" state.` },
        { status: 400 }
      );
    }

    const authoritativeDocId = payData.notes?.customerDocId || customerDocId;
    const amountInRupees = Number(payData.amount) / 100;

    const result = await recordVerifiedRazorpayPayment({
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
      customerDocId: authoritativeDocId,
      amountInRupees,
      method: (payData.method || "UPI").toUpperCase(),
      source: "checkout_verify",
    });

    return NextResponse.json({
      success: true,
      ...result,
      paymentId: razorpay_payment_id,
    });
  } catch (err: any) {
    console.error("verify payment error:", err);
    return NextResponse.json(
      { error: err?.message || "Verification failed." },
      { status: 500 }
    );
  }
}
