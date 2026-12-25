import { z } from "zod";
import { getAdminDb } from "@/lib/firebase-admin";
import { PaymentValidationError } from "./types";

export type CommissionFeeType = "PERCENTAGE" | "FLAT";

export interface CommissionRule {
  feeType: CommissionFeeType;
  feeValue: number;
  passPgFeesToVendor: boolean;
}

export type CommissionSource = "operator_override" | "global_default";

export interface ResolvedCommissionSplit {
  source: CommissionSource;
  feeType: CommissionFeeType;
  feeValue: number;
  passPgFeesToVendor: boolean;
  grossAmount: number;
  commissionAmount: number;
  operatorShare: number;
}

export const commissionRuleSchema = z
  .object({
    feeType: z.enum(["PERCENTAGE", "FLAT"]),
    feeValue: z.coerce
      .number()
      .refine((v) => Number.isFinite(v) && !Number.isNaN(v), "Commission fee must be a valid number.")
      .refine((v) => v >= 0, "Commission fee cannot be negative."),
    passPgFeesToVendor: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.feeType === "PERCENTAGE" && data.feeValue > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["feeValue"],
        message: "Percentage commission must be between 0 and 100.",
      });
    }
    if (data.feeType === "FLAT" && data.feeValue > 50000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["feeValue"],
        message: "Flat commission cannot exceed ₹50,000.",
      });
    }
  });

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Validates and normalizes a Super-Admin commission rule.
 */
export function validateCommissionRule(raw: unknown): CommissionRule {
  const parsed = commissionRuleSchema.safeParse(raw);
  if (!parsed.success) {
    throw new PaymentValidationError(
      parsed.error.issues[0]?.message || "Invalid commission rule.",
      400
    );
  }
  return {
    feeType: parsed.data.feeType,
    feeValue: round2(parsed.data.feeValue),
    passPgFeesToVendor: Boolean(parsed.data.passPgFeesToVendor),
  };
}

/**
 * Picks operator override when configured; otherwise falls back to global default.
 */
export function selectActiveCommissionRule(params: {
  operatorOverride?: Partial<CommissionRule> | null;
  globalDefault?: Partial<CommissionRule> | null;
}): { rule: CommissionRule; source: CommissionSource } {
  const { operatorOverride, globalDefault } = params;

  if (operatorOverride && operatorOverride.feeType && operatorOverride.feeValue !== undefined) {
    return {
      rule: validateCommissionRule({
        feeType: operatorOverride.feeType,
        feeValue: operatorOverride.feeValue,
        passPgFeesToVendor: operatorOverride.passPgFeesToVendor ?? false,
      }),
      source: "operator_override",
    };
  }

  if (globalDefault && globalDefault.feeType && globalDefault.feeValue !== undefined) {
    return {
      rule: validateCommissionRule({
        feeType: globalDefault.feeType,
        feeValue: globalDefault.feeValue,
        passPgFeesToVendor: globalDefault.passPgFeesToVendor ?? false,
      }),
      source: "global_default",
    };
  }

  throw new PaymentValidationError(
    "Platform commission is not configured yet. Ask Super-Admin to configure global commission settings.",
    500
  );
}

/**
 * Calculates deterministic split amounts ensuring operatorShare is strictly positive.
 */
export function calculateCommissionSplit(
  grossAmountRaw: number,
  rule: CommissionRule,
  source: CommissionSource
): ResolvedCommissionSplit {
  const grossAmount = round2(grossAmountRaw);
  if (!Number.isFinite(grossAmount) || grossAmount <= 0) {
    throw new PaymentValidationError("Bill amount must be greater than ₹0.", 400);
  }

  const normalizedRule = validateCommissionRule(rule);
  const rawCommission =
    normalizedRule.feeType === "PERCENTAGE"
      ? (grossAmount * normalizedRule.feeValue) / 100
      : normalizedRule.feeValue;

  const commissionAmount = round2(rawCommission);
  const operatorShare = round2(grossAmount - commissionAmount);

  if (commissionAmount < 0 || commissionAmount >= grossAmount || operatorShare <= 0) {
    throw new PaymentValidationError(
      `Commission (₹${commissionAmount}) cannot equal or exceed customer bill (₹${grossAmount}).`,
      400
    );
  }

  return {
    source,
    feeType: normalizedRule.feeType,
    feeValue: normalizedRule.feeValue,
    passPgFeesToVendor: normalizedRule.passPgFeesToVendor,
    grossAmount,
    commissionAmount,
    operatorShare,
  };
}

/**
 * Server helper: resolves live commission configuration from Firestore for an operator
 * (`tenants/{adminId}.commissionOverride` -> `settings/commission_config`) and calculates split.
 */
export async function resolveOperatorCommissionSplit(
  adminId: string,
  grossAmount: number
): Promise<ResolvedCommissionSplit> {
  if (!adminId.trim()) {
    throw new PaymentValidationError("Operator tenant ID is missing.", 400);
  }

  const adminDb = getAdminDb();
  const [tenantSnap, globalSnap] = await Promise.all([
    adminDb.collection("tenants").doc(adminId).get(),
    adminDb.collection("settings").doc("commission_config").get(),
  ]);

  const operatorOverride = tenantSnap.exists
    ? (tenantSnap.data()?.commissionOverride as Partial<CommissionRule> | null | undefined)
    : null;
  const globalDefault = globalSnap.exists
    ? (globalSnap.data() as Partial<CommissionRule> | null | undefined)
    : null;

  const { rule, source } = selectActiveCommissionRule({
    operatorOverride,
    globalDefault,
  });

  return calculateCommissionSplit(grossAmount, rule, source);
}

export interface CustomerPlatformFeeConfig {
  feeType: CommissionFeeType;
  feeValue: number;
}

export interface ComputedCustomerPlatformFee {
  feeType: CommissionFeeType;
  feeValue: number;
  baseAmount: number;
  feeAmount: number;
  grossAmount: number;
}

export const DEFAULT_CUSTOMER_PLATFORM_FEE: CustomerPlatformFeeConfig = {
  feeType: "PERCENTAGE",
  feeValue: 0,
};

export const customerPlatformFeeSchema = z
  .object({
    feeType: z.enum(["PERCENTAGE", "FLAT"]),
    feeValue: z.coerce
      .number()
      .refine((v) => Number.isFinite(v) && !Number.isNaN(v), "Platform fee must be a valid number.")
      .refine((v) => v >= 0, "Platform fee cannot be negative."),
  })
  .superRefine((data, ctx) => {
    if (data.feeType === "PERCENTAGE" && data.feeValue > 10) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["feeValue"],
        message: "Customer percentage platform fee cannot exceed 10%.",
      });
    }
    if (data.feeType === "FLAT" && data.feeValue > 25) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["feeValue"],
        message: "Customer flat platform fee cannot exceed ₹25.",
      });
    }
  });

export function validateCustomerPlatformFee(raw: unknown): CustomerPlatformFeeConfig {
  const parsed = customerPlatformFeeSchema.safeParse(raw);
  if (!parsed.success) {
    throw new PaymentValidationError(
      parsed.error.issues[0]?.message || "Invalid customer platform fee.",
      400
    );
  }
  return {
    feeType: parsed.data.feeType,
    feeValue: round2(parsed.data.feeValue),
  };
}

export function normalizeCustomerPlatformFee(raw: unknown): CustomerPlatformFeeConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_CUSTOMER_PLATFORM_FEE };
  }
  try {
    return validateCustomerPlatformFee(raw);
  } catch {
    return { ...DEFAULT_CUSTOMER_PLATFORM_FEE };
  }
}

export function computeCustomerPlatformFee(
  baseAmountRaw: number,
  configRaw?: unknown
): ComputedCustomerPlatformFee {
  const baseAmount = round2(baseAmountRaw);
  if (!Number.isFinite(baseAmount) || baseAmount <= 0) {
    throw new PaymentValidationError("Bill amount must be greater than ₹0.", 400);
  }

  const config = normalizeCustomerPlatformFee(configRaw);
  const feeAmount =
    config.feeValue <= 0
      ? 0
      : config.feeType === "PERCENTAGE"
        ? round2((baseAmount * config.feeValue) / 100)
        : round2(config.feeValue);
  const grossAmount = round2(baseAmount + feeAmount);

  return {
    feeType: config.feeType,
    feeValue: config.feeValue,
    baseAmount,
    feeAmount,
    grossAmount,
  };
}
