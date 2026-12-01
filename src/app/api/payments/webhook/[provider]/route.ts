import { NextRequest, NextResponse } from "next/server";
import { PaymentGatewayFactory } from "@/lib/payments/gateway-factory";
import { recordVerifiedGatewayPayment } from "@/lib/payments/ledger-recorder";
import { PaymentProviderName, PaymentValidationError } from "@/lib/payments/types";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider } = await context.params;
    const normalized = (provider || "").trim().toLowerCase();

    if (normalized !== "cashfree" && normalized !== "razorpay") {
      return NextResponse.json({ error: "Unknown payment provider." }, { status: 400 });
    }

    const rawBody = await req.text();
    const gateway = PaymentGatewayFactory.getGateway(normalized as PaymentProviderName);
    const verified = await gateway.verifyAndParseWebhook(rawBody, req.headers);

    if (!verified) {
      return NextResponse.json({ received: true, ignored: true });
    }

    const result = await recordVerifiedGatewayPayment({
      ...verified,
      source: "webhook",
    });

    return NextResponse.json({ received: true, ...result });
  } catch (err: any) {
    if (err instanceof PaymentValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("payments/webhook error:", err);
    return NextResponse.json(
      { error: err?.message || "Webhook processing failed." },
      { status: 500 }
    );
  }
}
