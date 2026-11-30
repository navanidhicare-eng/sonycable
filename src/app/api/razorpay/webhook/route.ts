import { NextRequest, NextResponse } from "next/server";
import { recordVerifiedRazorpayPayment, verifyHmacSignature } from "@/lib/razorpay-server";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-razorpay-signature") || "";
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || "";

    if (!webhookSecret) {
      console.error("RAZORPAY_WEBHOOK_SECRET is not configured.");
      return NextResponse.json({ error: "Webhook secret missing." }, { status: 500 });
    }

    if (!verifyHmacSignature(rawBody, signature, webhookSecret)) {
      return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
    }

    const event = JSON.parse(rawBody);
    const eventName = event?.event;

    if (eventName !== "payment.captured" && eventName !== "order.paid") {
      return NextResponse.json({ received: true, ignored: eventName });
    }

    const paymentEntity = event?.payload?.payment?.entity;
    if (!paymentEntity?.id) {
      return NextResponse.json({ received: true, skipped: "No payment entity" });
    }

    const customerDocId = (paymentEntity.notes?.customerDocId || "").toString().trim();
    if (!customerDocId) {
      return NextResponse.json({ received: true, skipped: "No customerDocId in notes" });
    }

    const amountInRupees = Number(paymentEntity.amount) / 100;
    const result = await recordVerifiedRazorpayPayment({
      paymentId: paymentEntity.id,
      orderId: paymentEntity.order_id || "",
      customerDocId,
      amountInRupees,
      method: (paymentEntity.method || "UPI").toUpperCase(),
      source: "webhook",
    });

    return NextResponse.json({ received: true, ...result });
  } catch (err: any) {
    console.error("Razorpay webhook error:", err);
    return NextResponse.json(
      { error: err?.message || "Webhook processing failed." },
      { status: 500 }
    );
  }
}
