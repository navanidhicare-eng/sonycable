import { PaymentValidationError } from "./types";

export interface SaasValidationInput {
  intentData?: Record<string, any> | null;
  tenantId: string;
  planId: string;
  planPriceInRupees: number;
  planDurationDays: number;
  verifiedAmountInRupees: number;
  verifiedCustomerDocId: string;
}

export interface ValidatedSaasOrder {
  authoritativePlanId: string;
  authoritativeDurationDays: number;
  expectedAmount: number;
}

/**
 * Prevents SaaS plan-upgrade / tenant-mismatch bypasses by enforcing that the
 * verified payment amount and gateway customer tag match the target tenant & plan.
 */
export function validateSaasPaymentMatch(input: SaasValidationInput): ValidatedSaasOrder {
  const {
    intentData,
    tenantId,
    planId,
    planPriceInRupees,
    planDurationDays,
    verifiedAmountInRupees,
    verifiedCustomerDocId,
  } = input;

  if (!tenantId || !verifiedCustomerDocId || verifiedCustomerDocId !== tenantId) {
    throw new PaymentValidationError(
      "Payment tenant mismatch. This payment does not belong to the requested operator account.",
      403
    );
  }

  let authoritativePlanId = planId;
  let authoritativeDurationDays = planDurationDays;
  let expectedAmount = planPriceInRupees;

  if (intentData) {
    if (intentData.mode !== "saas" || String(intentData.tenantId || "") !== tenantId) {
      throw new PaymentValidationError("Invalid SaaS payment intent for this tenant.", 403);
    }
    if (intentData.planId) {
      authoritativePlanId = String(intentData.planId);
    }
    const intentDuration = Number(intentData.durationDays);
    if (Number.isFinite(intentDuration) && intentDuration > 0) {
      authoritativeDurationDays = intentDuration;
    }
    const intentExpected = Number(intentData.expectedAmount);
    if (Number.isFinite(intentExpected) && intentExpected > 0) {
      expectedAmount = intentExpected;
    }
  }

  if (!Number.isFinite(verifiedAmountInRupees) || verifiedAmountInRupees + 0.01 < expectedAmount) {
    throw new PaymentValidationError(
      `Paid amount (₹${verifiedAmountInRupees}) is less than required plan price (₹${expectedAmount}).`,
      400
    );
  }

  return {
    authoritativePlanId,
    authoritativeDurationDays,
    expectedAmount,
  };
}

/**
 * Only allows auto-recharge fulfillment when backed by a matching server-created
 * `payment_intents` document, preventing client URL/body package tampering.
 */
export function resolveAuthoritativeRechargePackage(
  intentData: Record<string, any> | null | undefined,
  customerDocId: string
): string {
  if (!intentData || intentData.mode !== "recharge") {
    return "";
  }
  const intentCust = String(intentData.customerDocId || "").trim();
  const intentPkg = String(intentData.packageId || "").trim();
  if (!intentCust || intentCust !== customerDocId || !intentPkg) {
    return "";
  }
  return intentPkg;
}
