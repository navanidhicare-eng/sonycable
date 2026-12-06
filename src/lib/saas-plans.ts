import { db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";

export interface SaasPlanConfig {
  id: "monthly" | "yearly";
  label: string;
  priceInRupees: number;
  durationDays: number;
  badge: string;
  description: string;
}

export interface SaasPlansConfig {
  monthly: SaasPlanConfig;
  yearly: SaasPlanConfig;
  trialDays: number;
}

export const DEFAULT_TRIAL_DAYS = 14;

export const SAAS_PLANS: Record<SaasPlanConfig["id"], SaasPlanConfig> = {
  monthly: {
    id: "monthly",
    label: "Monthly Pro",
    priceInRupees: 299,
    durationDays: 30,
    badge: "Popular",
    description: "Full access for 30 days • Unlimited customers & WhatsApp billing",
  },
  yearly: {
    id: "yearly",
    label: "Yearly Pro",
    priceInRupees: 2999,
    durationDays: 365,
    badge: "Save ₹589",
    description: "Full access for 365 days • Priority support included",
  },
};

export function buildSaasPlansConfig(data?: Record<string, any>): SaasPlansConfig {
  const mPrice = Math.max(1, Number(data?.monthlyPrice ?? SAAS_PLANS.monthly.priceInRupees) || 299);
  const mDays = Math.max(1, Number(data?.monthlyDays ?? SAAS_PLANS.monthly.durationDays) || 30);
  const yPrice = Math.max(1, Number(data?.yearlyPrice ?? SAAS_PLANS.yearly.priceInRupees) || 2999);
  const yDays = Math.max(1, Number(data?.yearlyDays ?? SAAS_PLANS.yearly.durationDays) || 365);
  const trialDays = Math.max(1, Number(data?.trialDays ?? DEFAULT_TRIAL_DAYS) || 14);
  const savings = Math.max(0, mPrice * 12 - yPrice);

  return {
    monthly: {
      id: "monthly",
      label: "Monthly Pro",
      priceInRupees: mPrice,
      durationDays: mDays,
      badge: "Popular",
      description: `Full access for ${mDays} days • Unlimited customers & WhatsApp billing`,
    },
    yearly: {
      id: "yearly",
      label: "Yearly Pro",
      priceInRupees: yPrice,
      durationDays: yDays,
      badge: savings > 0 ? `Save ₹${savings}` : "Best Value",
      description: `Full access for ${yDays} days • Priority support included`,
    },
    trialDays,
  };
}

export async function fetchLiveSaasPlans(): Promise<SaasPlansConfig> {
  try {
    const snap = await getDoc(doc(db, "app_config", "saas_plans"));
    if (snap.exists()) {
      return buildSaasPlansConfig(snap.data());
    }
  } catch {
    // Fall back to defaults cleanly
  }
  return buildSaasPlansConfig();
}

export function resolveSaasPlan(
  planId: string | null | undefined,
  plans: SaasPlansConfig = buildSaasPlansConfig()
): SaasPlanConfig {
  if (planId === "yearly") return plans.yearly;
  return plans.monthly;
}
