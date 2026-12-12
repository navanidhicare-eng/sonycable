import { db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";
import { decryptSecretJson } from "@/lib/crypto/nxt-cipher";
import { CashfreeGateway } from "./cashfree-gateway";
import { RazorpayGateway } from "./razorpay-gateway";
import { PaymentGateway, PaymentProviderName, PaymentValidationError } from "./types";

interface TenantGatewaySecret {
  provider: PaymentProviderName;
  keyId: string;
  keySecret: string;
  environment?: "sandbox" | "production";
}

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
   * Resolves the operator's own encrypted payment gateway if configured,
   * falling back to the global env gateway when not set.
   */
  static async getGatewayForTenant(
    adminId: string,
    preferredProvider?: PaymentProviderName
  ): Promise<PaymentGateway> {
    if (adminId) {
      try {
        const snap = await getDoc(doc(db, "tenant_payment_configs", adminId));
        if (snap.exists() && snap.data()?.enabled !== false && snap.data()?.encryptedCreds) {
          const creds = decryptSecretJson<TenantGatewaySecret>(
            String(snap.data().encryptedCreds)
          );
          if (!preferredProvider || creds.provider === preferredProvider) {
            if (creds.provider === "cashfree") {
              return new CashfreeGateway({
                appId: creds.keyId,
                secretKey: creds.keySecret,
                environment: creds.environment === "production" ? "production" : "sandbox",
              });
            }
            if (creds.provider === "razorpay") {
              return new RazorpayGateway({
                keyId: creds.keyId,
                keySecret: creds.keySecret,
              });
            }
          }
        }
      } catch (e) {
        console.error("Failed to load tenant payment config:", e);
      }
    }
    return preferredProvider ? this.getGateway(preferredProvider) : this.getActiveGateway();
  }
}
