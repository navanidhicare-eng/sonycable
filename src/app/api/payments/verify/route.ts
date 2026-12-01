import { NextRequest, NextResponse } from "next/server";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { recordVerifiedGatewayPayment } from "@/lib/payments/ledger-recorder";
import { PaymentProviderName, PaymentValidationError } from "@/lib/payments/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const providerRaw = (body?.provider || "").toString().trim().toLowerCase();
    const customerDocId = (body?.customerDocId || "").toString().trim();

    if (!customerDocId) {
      return NextResponse.json({ error: "Customer ID is required." }, { status: 400 });
    }

    const gateway =
      providerRaw === "cashfree" || providerRaw === "razorpay"
        ? PaymentGatewayFactory.getGateway(providerRaw as PaymentProviderName)
        : PaymentGatewayFactory.getActiveGateway();

    const verified = await gateway.verifyPayment({
      orderId: body?.orderId || body?.razorpay_order_id,
      paymentId: body?.paymentId || body?.razorpay_payment_id,
      signature: body?.signature || body?.razorpay_signature,
      customerDocId,
    });

    const result = await recordVerifiedGatewayPayment({
      ...verified,
      source: "checkout_verify",
    });

    return NextResponse.json({
      success: true,
      provider: verified.provider,
      paymentId: verified.paymentId,
      orderId: verified.orderId,
      ...result,
    });
  } catch (err: any) {
    if (err instanceof PaymentValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("payments/verify error:", err);
    return NextResponse.json(
      { error: err?.message || "Payment verification failed." },
      { status: 500 }
    );
  }
}
