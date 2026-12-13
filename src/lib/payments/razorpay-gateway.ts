import Razorpay from "razorpay";
import {
  BasePaymentGateway,
  CreateOrderInput,
  CreateOrderOutput,
  PaymentValidationError,
  VerifiedPaymentDetails,
  VerifyPaymentInput,
} from "./types";

export interface RazorpayConfigOverride {
  keyId: string;
  keySecret: string;
}

export class RazorpayGateway extends BasePaymentGateway {
  readonly name = "razorpay" as const;
  private readonly override?: RazorpayConfigOverride;

  constructor(override?: RazorpayConfigOverride) {
    super();
    this.override = override;
  }

  private getCredentials() {
    const keyId = (this.override?.keyId ?? process.env.RAZORPAY_KEY_ID ?? "").trim();
    const keySecret = (this.override?.keySecret ?? process.env.RAZORPAY_KEY_SECRET ?? "").trim();
    if (!keyId || !keySecret) {
      throw new PaymentValidationError(
        "Razorpay API credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.",
        500
      );
    }
    return { keyId, keySecret };
  }

  private getClient() {
    const { keyId, keySecret } = this.getCredentials();
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
  }

  async createOrder(input: CreateOrderInput): Promise<CreateOrderOutput> {
    const amountInRupees = this.validateAmount(input.amountInRupees);
    const amountInPaise = Math.round(amountInRupees * 100);
    const { keyId } = this.getCredentials();
    const client = this.getClient();

    try {
      const order = await client.orders.create({
        amount: amountInPaise,
        currency: "INR",
        receipt: `sony_${input.customerDocId.slice(0, 12)}_${Date.now()}`.slice(0, 40),
        notes: {
          customerDocId: input.customerDocId,
          customerId: input.customerCode,
          customerName: input.customerName,
        },
      });

      return {
        provider: "razorpay",
        orderId: order.id,
        amount: Number(order.amount),
        amountInRupees,
        currency: order.currency || "INR",
        keyId,
      };
    } catch (err: any) {
      const status = err?.statusCode === 401 ? 401 : 502;
      throw new PaymentValidationError(
        err?.error?.description || err?.message || "Failed to initialize Razorpay order.",
        status
      );
    }
  }

  async verifyPayment(input: VerifyPaymentInput): Promise<VerifiedPaymentDetails> {
    const orderId = (input.orderId || "").trim();
    const paymentId = (input.paymentId || "").trim();
    const signature = (input.signature || "").trim();
    const customerDocId = (input.customerDocId || "").trim();

    if (!orderId || !paymentId || !signature || !customerDocId) {
      throw new PaymentValidationError("Missing Razorpay verification parameters.", 400);
    }

    const { keySecret } = this.getCredentials();
    if (!this.verifyHmac(`${orderId}|${paymentId}`, signature, keySecret, "hex")) {
      throw new PaymentValidationError("Invalid Razorpay payment signature.", 400);
    }

    const client = this.getClient();
    const payData: any = await client.payments.fetch(paymentId);

    if (!payData?.id) {
      throw new PaymentValidationError("Could not fetch payment from Razorpay.", 502);
    }

    if (payData.status !== "captured" && payData.status !== "authorized") {
      throw new PaymentValidationError(`Payment is in "${payData.status}" state.`, 400);
    }

    const authoritativeDocId = payData.notes?.customerDocId || customerDocId;
    const amountInRupees = this.validateAmount(Number(payData.amount) / 100);

    return {
      provider: "razorpay",
      orderId,
      paymentId,
      customerDocId: authoritativeDocId,
      amountInRupees,
      method: (payData.method || "UPI").toString().toUpperCase(),
    };
  }

  async verifyAndParseWebhook(
    rawBody: string,
    headers: Headers
  ): Promise<VerifiedPaymentDetails | null> {
    const signature = headers.get("x-razorpay-signature") || "";
    const candidateSecrets = this.override?.keySecret
      ? [process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || "", this.override.keySecret.trim()].filter(Boolean)
      : [process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || ""].filter(Boolean);

    if (candidateSecrets.length === 0) {
      throw new PaymentValidationError("Razorpay webhook secret is not configured.", 500);
    }

    const signatureValid = candidateSecrets.some((sec) =>
      this.verifyHmac(rawBody, signature, sec, "hex")
    );
    if (!signatureValid) {
      throw new PaymentValidationError("Invalid Razorpay webhook signature.", 400);
    }

    const event = JSON.parse(rawBody);
    const eventName = event?.event;
    if (eventName !== "payment.captured" && eventName !== "order.paid") {
      return null;
    }

    const paymentEntity = event?.payload?.payment?.entity;
    if (!paymentEntity?.id) {
      return null;
    }

    const customerDocId = (paymentEntity.notes?.customerDocId || "").toString().trim();
    if (!customerDocId) {
      return null;
    }

    const amountInRupees = this.validateAmount(Number(paymentEntity.amount) / 100);

    return {
      provider: "razorpay",
      orderId: (paymentEntity.order_id || "").toString(),
      paymentId: paymentEntity.id.toString(),
      customerDocId,
      amountInRupees,
      method: (paymentEntity.method || "UPI").toString().toUpperCase(),
    };
  }
}
