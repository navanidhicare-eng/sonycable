import crypto from "crypto";

export type PaymentProviderName = "cashfree" | "razorpay";

export const PAYMENT_LIMITS = {
  MIN_RUPEES: 1,
  MAX_RUPEES: 50000,
} as const;

export interface CreateOrderInput {
  customerDocId: string;
  customerCode: string;
  customerName: string;
  customerMobile: string;
  amountInRupees: number;
  returnBaseUrl: string;
  returnPath?: string;
}

export interface CreateOrderOutput {
  provider: PaymentProviderName;
  orderId: string;
  amount: number; // in paise for Razorpay or rupees*100 normalized? Let's keep amountInRupees + paise explicit!
  amountInRupees: number;
  currency: string;
  // Cashfree fields
  paymentSessionId?: string;
  environment?: "sandbox" | "production";
  // Razorpay fields
  keyId?: string;
}

export interface VerifyPaymentInput {
  orderId?: string;
  paymentId?: string;
  signature?: string;
  customerDocId: string;
}

export interface VerifiedPaymentDetails {
  provider: PaymentProviderName;
  orderId: string;
  paymentId: string;
  customerDocId: string;
  amountInRupees: number;
  method: string;
}

export interface PaymentGateway {
  readonly name: PaymentProviderName;
  createOrder(input: CreateOrderInput): Promise<CreateOrderOutput>;
  verifyPayment(input: VerifyPaymentInput): Promise<VerifiedPaymentDetails>;
  verifyAndParseWebhook(rawBody: string, headers: Headers): Promise<VerifiedPaymentDetails | null>;
}

export class PaymentValidationError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "PaymentValidationError";
    this.statusCode = statusCode;
  }
}

export abstract class BasePaymentGateway implements PaymentGateway {
  abstract readonly name: PaymentProviderName;

  abstract createOrder(input: CreateOrderInput): Promise<CreateOrderOutput>;
  abstract verifyPayment(input: VerifyPaymentInput): Promise<VerifiedPaymentDetails>;
  abstract verifyAndParseWebhook(rawBody: string, headers: Headers): Promise<VerifiedPaymentDetails | null>;

  /**
   * Validates and normalizes payment amount to 2 decimal places.
   */
  public validateAmount(rawAmount: unknown): number {
    if (typeof rawAmount === "string" && rawAmount.trim() === "") {
      throw new PaymentValidationError("Amount is required.", 400);
    }
    const num = Number(rawAmount);
    if (!Number.isFinite(num) || Number.isNaN(num)) {
      throw new PaymentValidationError("Amount must be a valid number.", 400);
    }
    if (num < PAYMENT_LIMITS.MIN_RUPEES || num > PAYMENT_LIMITS.MAX_RUPEES) {
      throw new PaymentValidationError(
        `Amount must be between ₹${PAYMENT_LIMITS.MIN_RUPEES} and ₹${PAYMENT_LIMITS.MAX_RUPEES}.`,
        400
      );
    }
    return Math.round(num * 100) / 100;
  }

  /**
   * Sanitizes phone number to 10 digits for gateway APIs.
   */
  protected sanitizePhone(mobile: string): string {
    const digits = (mobile || "").replace(/[^0-9]/g, "");
    if (digits.length >= 10) return digits.slice(-10);
    return "9010737882";
  }

  /**
   * Timing-safe HMAC-SHA256 verification supporting hex or base64 digests.
   */
  public verifyHmac(
    payload: string,
    providedSignature: string,
    secret: string,
    encoding: "hex" | "base64" = "hex"
  ): boolean {
    if (!payload || !providedSignature || !secret) return false;
    const expected = crypto.createHmac("sha256", secret).update(payload).digest(encoding);
    const expectedBuf = Buffer.from(expected, "utf8");
    const actualBuf = Buffer.from(providedSignature.trim(), "utf8");
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  }
}
