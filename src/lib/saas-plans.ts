export interface SaasPlanConfig {
  id: "monthly" | "yearly";
  label: string;
  priceInRupees: number;
  durationDays: number;
  badge: string;
  description: string;
}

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

export function resolveSaasPlan(planId: string | null | undefined): SaasPlanConfig {
  if (planId === "yearly") return SAAS_PLANS.yearly;
  return SAAS_PLANS.monthly;
}
