import { NextRequest } from "next/server";

interface BucketEntry {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, BucketEntry>();
const MAX_BUCKETS = 5000;

export function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    return fwd.split(",")[0].trim();
  }
  return req.headers.get("x-real-ip") || "unknown";
}

/**
 * In-memory sliding-window rate limiter to protect public customer routes
 * against brute-force mobile enumeration or complaint spam.
 */
export function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
  nowMs = Date.now()
): { allowed: boolean; retryAfterSec: number } {
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, entry] of buckets.entries()) {
      if (entry.resetAt <= nowMs) {
        buckets.delete(k);
      }
    }
    if (buckets.size > MAX_BUCKETS) {
      buckets.clear();
    }
  }

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= nowMs) {
    buckets.set(key, { count: 1, resetAt: nowMs + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

const MAX_RETRACKS_PER_DAY = 3;
const RETRACK_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export function checkRetrackRateLimit(timestamps: number[], nowMs = Date.now()): {
  allowed: boolean;
  reason?: string;
  recent24h: number[];
} {
  const recent24h = timestamps
    .filter((t) => Number.isFinite(t) && nowMs - t < ONE_DAY_MS)
    .sort((a, b) => a - b);

  if (recent24h.length >= MAX_RETRACKS_PER_DAY) {
    return {
      allowed: false,
      reason: `Daily box refresh limit (${MAX_RETRACKS_PER_DAY}/day) reached. Please contact helpline.`,
      recent24h,
    };
  }

  const last = recent24h[recent24h.length - 1];
  if (last && nowMs - last < RETRACK_COOLDOWN_MS) {
    const minsLeft = Math.ceil((RETRACK_COOLDOWN_MS - (nowMs - last)) / 60000);
    return {
      allowed: false,
      reason: `Box was recently refreshed. Please wait ${minsLeft} minute(s) before trying again.`,
      recent24h,
    };
  }

  return { allowed: true, recent24h };
}

