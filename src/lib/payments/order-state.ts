export type OrderIntentStatus = "CREATED" | "PENDING" | "PAID" | "SETTLED" | "FAILED";

const ORDER_RANK: Record<OrderIntentStatus, number> = {
  CREATED: 1,
  PENDING: 2,
  FAILED: 2,
  PAID: 3,
  SETTLED: 4,
};

/**
 * Enforces a strict one-way order state machine (`CREATED` -> `PENDING`/`FAILED` -> `PAID` -> `SETTLED`).
 * Prevents out-of-order PENDING/FAILED events from overwriting a confirmed PAID or SETTLED order.
 */
export function canTransitionOrderStatus(
  currentRaw: unknown,
  next: OrderIntentStatus
): boolean {
  const cur = String(currentRaw || "CREATED").trim().toUpperCase() as OrderIntentStatus;
  if (!(cur in ORDER_RANK)) {
    return true;
  }
  if (cur === next) return false;
  if (cur === "PAID" || cur === "SETTLED") {
    return next === "SETTLED" && cur === "PAID";
  }
  if (cur === "FAILED") {
    // Allow recovery only if authoritative gateway status later confirms PAID
    return next === "PAID";
  }
  return ORDER_RANK[next] >= ORDER_RANK[cur];
}
