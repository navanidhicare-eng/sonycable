import { ensureCashfreeReturnUrl } from "../cashfree/easy-split-client";
import { verifyCashfreeRawWebhook } from "./webhook-processor";
import {
  BasePaymentGateway,
  CreateOrderInput,
  CreateOrderOutput,
  PaymentValidationError,
  VerifiedPaymentDetails,
  VerifyPaymentInput,
} from "./types";

const CASHFREE_API_VERSION = "2023-08-01";

export interface CashfreeConfigOverride {
  appId: string;
  secretKey: string;
  environment: "sandbox" | "production";
}

export class CashfreeGateway extends BasePaymentGateway {
  readonly name = "cashfree" as const;
  private readonly override?: CashfreeConfigOverride;

  constructor(override?: CashfreeConfigOverride) {
    super();
    this.override = override;
  }

  private getConfig() {
    const appId = (this.override?.appId ?? process.env.CASHFREE_APP_ID ?? "").trim();
    const secretKey = (this.override?.secretKey ?? process.env.CASHFREE_SECRET_KEY ?? "").trim();
    const envRaw = (this.override?.environment ?? process.env.CASHFREE_ENV ?? "sandbox")
      .trim()
      .toLowerCase();
    const environment: "sandbox" | "production" =
      appId.startsWith("TEST")
        ? "sandbox"
        : envRaw === "production" || envRaw === "prod"
          ? "production"
          : "sandbox";

    if (!appId || !secretKey) {
      throw new PaymentValidationError(
        "Cashfree credentials (CASHFREE_APP_ID / CASHFREE_SECRET_KEY) are not configured on the server.",
        500
      );
    }

    const baseUrl =
      environment === "production"
        ? "https://api.cashfree.com/pg"
        : "https://sandbox.cashfree.com/pg";

    return { appId, secretKey, environment, baseUrl };
  }

  private buildHeaders(appId: string, secretKey: string): Record<string, string> {
    return {
      "Content-Type": "application/json",
      "x-api-version": CASHFREE_API_VERSION,
      "x-client-id": appId,
      "x-client-secret": secretKey,
    };
  }

  async createOrder(input: CreateOrderInput): Promise<CreateOrderOutput> {
    const amountInRupees = this.validateAmount(input.amountInRupees);
    const { appId, secretKey, environment, baseUrl } = this.getConfig();

    const safeDocId = input.customerDocId.replace(/[^a-zA-Z0-9_-]/g, "");
    const orderId = `cf_sony_${safeDocId.slice(0, 12)}_${Date.now()}`.slice(0, 48);
    const defaultPath = `/pay?id=${encodeURIComponent(input.customerDocId)}&order_id=${encodeURIComponent(orderId)}`;
    const customPath = input.returnPath
      ? `${input.returnPath}${input.returnPath.includes("?") ? "&" : "?"}order_id=${encodeURIComponent(orderId)}`
      : defaultPath;
    const returnUrl = ensureCashfreeReturnUrl(
      `${input.returnBaseUrl}${customPath}`,
      environment
    );

    const res = await fetch(`${baseUrl}/orders`, {
      method: "POST",
      headers: this.buildHeaders(appId, secretKey),
      body: JSON.stringify({
        order_id: orderId,
        order_amount: amountInRupees,
        order_currency: "INR",
        customer_details: {
          customer_id: safeDocId.slice(0, 45) || "cust",
          customer_name: (input.customerName || "Customer").slice(0, 80),
          customer_phone: this.sanitizePhone(input.customerMobile),
        },
        order_meta: {
          return_url: returnUrl,
        },
        order_tags: {
          customerDocId: input.customerDocId,
          customerId: input.customerCode,
        },
      }),
    });

    const data = await res.json();
    if (!res.ok || !data?.payment_session_id) {
      const status = res.status === 401 || res.status === 403 ? 401 : 502;
      throw new PaymentValidationError(
        data?.message || "Failed to initialize Cashfree payment order.",
        status
      );
    }

    return {
      provider: "cashfree",
      orderId: data.order_id || orderId,
      amount: Math.round(amountInRupees * 100),
      amountInRupees,
      currency: data.order_currency || "INR",
      paymentSessionId: data.payment_session_id,
      environment,
    };
  }

  async verifyPayment(input: VerifyPaymentInput): Promise<VerifiedPaymentDetails> {
    const orderId = (input.orderId || "").trim();
    const customerDocId = (input.customerDocId || "").trim();

    if (!orderId || !customerDocId) {
      throw new PaymentValidationError("Order ID and Customer ID are required.", 400);
    }

    const { appId, secretKey, baseUrl } = this.getConfig();
    const headers = this.buildHeaders(appId, secretKey);

    // 1. Fetch authoritative order from Cashfree
    const orderRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(orderId)}`, { headers });
    const orderData = await orderRes.json();

    if (!orderRes.ok || !orderData?.order_id) {
      throw new PaymentValidationError("Could not fetch order from Cashfree.", 502);
    }

    if (orderData.order_status !== "PAID") {
      throw new PaymentValidationError(
        `Order payment status is "${orderData.order_status || "PENDING"}".`,
        400
      );
    }

    // 2. Fetch authoritative payments for this order
    const payRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(orderId)}/payments`, { headers });
    const paymentsList = await payRes.json();

    const successPayment = Array.isArray(paymentsList)
      ? paymentsList.find((p: any) => p?.payment_status === "SUCCESS")
      : null;

    if (!successPayment?.cf_payment_id) {
      throw new PaymentValidationError("No successful payment record found for this order.", 400);
    }

    const authoritativeDocId = orderData.order_tags?.customerDocId || customerDocId;
    const amountInRupees = this.validateAmount(
      successPayment.payment_amount ?? orderData.order_amount
    );
    const methodGroup = (successPayment.payment_group || "UPI").toString().toUpperCase();

    return {
      provider: "cashfree",
      orderId,
      paymentId: successPayment.cf_payment_id.toString(),
      customerDocId: authoritativeDocId,
      amountInRupees,
      method: methodGroup,
    };
  }

  async verifyAndParseWebhook(
    rawBody: string,
    headers: Headers
  ): Promise<VerifiedPaymentDetails | null> {
    const signature = headers.get("x-webhook-signature") || "";
    const timestamp = headers.get("x-webhook-timestamp") || "";
    const candidateSecrets = this.override?.secretKey
      ? [this.override.secretKey.trim(), process.env.CASHFREE_WEBHOOK_SECRET?.trim() || ""].filter(Boolean)
      : [process.env.CASHFREE_WEBHOOK_SECRET?.trim() || "", process.env.CASHFREE_SECRET_KEY?.trim() || ""].filter(Boolean);

    if (candidateSecrets.length === 0) {
      throw new PaymentValidationError("Cashfree webhook secret is not configured.", 500);
    }

    // Cashfree v3 webhook signature = Base64(HMAC-SHA256(timestamp + rawBody, secret)) + 5-min replay check
    const sigCheck = verifyCashfreeRawWebhook({
      rawBody,
      signature,
      timestamp,
      candidateSecrets,
    });
    if (!sigCheck.valid) {
      throw new PaymentValidationError(sigCheck.reason || "Invalid Cashfree webhook signature.", 400);
    }

    const event = JSON.parse(rawBody);
    if (event?.type !== "PAYMENT_SUCCESS_WEBHOOK") {
      return null;
    }

    const order = event?.data?.order;
    const payment = event?.data?.payment;
    if (!order?.order_id || !payment?.cf_payment_id) {
      return null;
    }

    if (payment.payment_status !== "SUCCESS") {
      return null;
    }

    const customerDocId = (order.order_tags?.customerDocId || "").toString().trim();
    if (!customerDocId) {
      return null;
    }

    const amountInRupees = this.validateAmount(payment.payment_amount ?? order.order_amount);
    const method = (payment.payment_group || "UPI").toString().toUpperCase();

    return {
      provider: "cashfree",
      orderId: order.order_id.toString(),
      paymentId: payment.cf_payment_id.toString(),
      customerDocId,
      amountInRupees,
      method,
    };
  }
}
