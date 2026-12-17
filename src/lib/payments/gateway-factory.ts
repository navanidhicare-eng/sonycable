import { CashfreeGateway } from "./cashfree-gateway";
import { RazorpayGateway } from "./razorpay-gateway";
import { PaymentGateway, PaymentProviderName, PaymentValidationError } from "./types";

export class PaymentGatewayFactory {
  private static readonly registry: Record<PaymentProviderName, () => PaymentGateway> = {
    cashfree: () => new CashfreeGateway(),
    razorpay: () => new RazorpayGateway(),
  };

  /**
   * Resolves the active payment gateway configured via `PAYMENT_GATEWAY` env var.
   * Defaults to `cashfree`.
   */
  static getActiveGateway(): PaymentGateway {
    const raw = (process.env.PAYMENT_GATEWAY || "cashfree").trim().toLowerCase();
    if (raw === "cashfree" || raw === "razorpay") {
      return this.getGateway(raw);
    }
    throw new PaymentValidationError(`Unsupported PAYMENT_GATEWAY: "${raw}"`, 500);
  }

  /**
   * Instantiates a specific gateway provider by name.
   */
  static getGateway(provider: PaymentProviderName): PaymentGateway {
    const creator = this.registry[provider];
    if (!creator) {
      throw new PaymentValidationError(`Unknown payment provider: "${provider}"`, 400);
    }
    return creator();
  }

  /**
   * Resolves master gateway credentials. Individual per-operator BYO keys are
   * retired so only Easy Split + Master Cashfree env credentials are active.
   */
  static async getGatewayForTenant(
    _adminId: string,
    preferredProvider?: PaymentProviderName
  ): Promise<PaymentGateway> {
    return preferredProvider ? this.getGateway(preferredProvider) : this.getActiveGateway();
  }
}
