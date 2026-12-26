export type NxtRenewalAction = "RECHARGE" | "RENEWAL" | "LOCKED";

export interface NxtRenewalEligibility {
  action: NxtRenewalAction;
  allowed: boolean;
  nxtType: "NEW" | "RENEW";
  label: string;
  daysRemaining: number;
  daysSinceRecharge: number | null;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function parseToMs(val: any): number | null {
  if (!val) return null;
  if (typeof val?.toMillis === "function") return val.toMillis();
  if (typeof val?.toDate === "function") return val.toDate().getTime();
  if (val instanceof Date) {
    const t = val.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const t = Date.parse(val);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

function toIstDayIndex(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS);
}

/**
 * Evaluates NXT's renewal eligibility rule using IST calendar days:
 * - Expired / never recharged -> RECHARGE (allowed, type="NEW")
 * - Active & < 16 days since lastRechargeDate (i.e. >= 15 days validity left) -> LOCKED (not allowed, wait X days)
 * - Active & >= 16 days since lastRechargeDate (14 Days Left or less, or unknown lastRechargeDate) -> RENEWAL (allowed, type="RENEW")
 */
export function evaluateNxtRenewalEligibility(params: {
  customerType?: string | null;
  stbId?: string | null;
  lastRechargeDate?: any;
  expiryDate?: any;
  now?: Date;
}): NxtRenewalEligibility {
  const cType = String(params.customerType || "CABLE").trim().toUpperCase();
  const stb = String(params.stbId || "").trim();
  const nowMs = (params.now ?? new Date()).getTime();
  const todayDay = toIstDayIndex(nowMs);

  const lastMs = parseToMs(params.lastRechargeDate);
  const expiryMs = parseToMs(params.expiryDate);
  const daysSinceRecharge =
    lastMs !== null ? Math.max(0, todayDay - toIstDayIndex(lastMs)) : null;

  const isNxtBox = cType !== "DTH" && stb.length > 0;
  if (!isNxtBox) {
    return {
      action: "RECHARGE",
      allowed: true,
      nxtType: "NEW",
      label: "Recharge",
      daysRemaining: 0,
      daysSinceRecharge,
    };
  }

  const isExpired = expiryMs === null || toIstDayIndex(expiryMs) < todayDay;
  if (isExpired) {
    return {
      action: "RECHARGE",
      allowed: true,
      nxtType: "NEW",
      label: "Recharge",
      daysRemaining: 0,
      daysSinceRecharge,
    };
  }

  if (daysSinceRecharge !== null && daysSinceRecharge < 16) {
    const daysRemaining = 16 - daysSinceRecharge;
    return {
      action: "LOCKED",
      allowed: false,
      nxtType: "RENEW",
      label: `Renew in ${daysRemaining}d`,
      daysRemaining,
      daysSinceRecharge,
    };
  }

  return {
    action: "RENEWAL",
    allowed: true,
    nxtType: "RENEW",
    label: "Renewal",
    daysRemaining: 0,
    daysSinceRecharge,
  };
}
