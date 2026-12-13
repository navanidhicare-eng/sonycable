import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";

export type LogLevel = "warn" | "error" | "critical";
export type LogCategory = "payment" | "webhook" | "nxt" | "saas" | "security" | "system";

export const LOG_RETENTION_DAYS = 90;

export interface SystemLogInput {
  level: LogLevel;
  category: LogCategory;
  source: string;
  message: string;
  adminId?: string;
  customerId?: string;
  orderId?: string;
  paymentId?: string;
  metadata?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|authorization|cookie|encryptedCreds|keySecret|signature|private_key|apiKey/i;

/**
 * Recursively redacts secrets, tokens, passwords, and signatures before persisting logs.
 */
export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > 600 ? `${value.slice(0, 600)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Computes future Firestore TTL expiration Date (default 90 days).
 */
export function computeLogExpiryDate(days = LOG_RETENTION_DAYS, nowMs = Date.now()): Date {
  return new Date(nowMs + days * 24 * 60 * 60 * 1000);
}

/**
 * Persists only actionable warnings, errors, critical faults, and security blocks
 * to Firestore `system_logs` via Admin SDK with 90-day TTL (`expiresAt`).
 */
export async function logSystemEvent(input: SystemLogInput): Promise<void> {
  try {
    const cleanMsg = String(input.message || "").trim().slice(0, 500);
    await getAdminDb()
      .collection("system_logs")
      .add({
        level: input.level,
        category: input.category,
        source: String(input.source || "server").slice(0, 100),
        message: cleanMsg || "(no message)",
        adminId: input.adminId ? String(input.adminId).slice(0, 128) : "",
        customerId: input.customerId ? String(input.customerId).slice(0, 128) : "",
        orderId: input.orderId ? String(input.orderId).slice(0, 128) : "",
        paymentId: input.paymentId ? String(input.paymentId).slice(0, 128) : "",
        metadata: input.metadata
          ? (redactSensitiveData(input.metadata) as Record<string, unknown>)
          : {},
        resolved: false,
        createdAt: AdminTimestamp.now(),
        expiresAt: AdminTimestamp.fromDate(computeLogExpiryDate()),
      });
  } catch (err) {
    console.error("[system-logger] Failed to write system_log:", err);
  }
}
