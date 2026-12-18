import crypto from "crypto";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { decryptSecretJson, encryptSecretJson } from "@/lib/crypto/nxt-cipher";
import {
  executeSelfRechargeFulfillment,
  ExecuteSelfRechargeOutcome,
} from "@/lib/payments/self-recharge";
import { logSystemEvent } from "@/lib/system-logger";

export const LEASE_TTL_MS = 55_000;
export const COOKIE_TTL_MS = 10 * 60 * 1000;
export const MIN_SPACING_MS = 5_000;
export const MAX_SPACING_MS = 12_000;
export const MAX_QUEUE_RETRIES = 3;
export const DEFAULT_MAX_DRAIN_MS = 42_000;

export type QueueJobStatus =
  | "queued"
  | "processing"
  | "retry_wait"
  | "manual_action_needed"
  | "pending"
  | "resolved";

export type FailureClassification = "permanent" | "transient";

export interface QueuedNxtJob {
  id: string;
  adminId: string;
  customerId: string;
  customerName: string;
  stbId: string;
  packageId: string;
  packageName: string;
  orderId: string;
  amountPaid: number;
  status: QueueJobStatus;
  retryCount: number;
  nextRunAtMs: number;
  createdAtMs: number;
  reason?: string;
}

export interface DrainOutcome {
  acquired: boolean;
  processed: number;
  succeeded: number;
  failed: number;
  hasMoreRemaining: boolean;
  targetOutcome?: ExecuteSelfRechargeOutcome;
}

const PERMANENT_ERROR_PATTERNS = [
  "not enough credit",
  "insufficient balance",
  "insufficient credit",
  "low balance",
  "wallet balance",
  "can not found",
  "box not found",
  "not mapped on nxt",
  "basepack already exist",
  "pack already active",
  "already subscribed",
  "missing stb",
  "invalid parameters",
  "not linked",
  "not configured",
  "cross-tenant",
  "clear remaining",
  "login failed",
  "invalid password",
  "invalid credentials",
  "account locked",
  "captcha",
  "customer or package not found",
];

/**
 * Classifies NXT / fulfillment failures so deterministic issues (e.g. empty MSO wallet,
 * missing CAN, wrong password, active pack) fail fast to `manual_action_needed`, while
 * transient glitches (timeouts, 5xx, cart busy) retry up to MAX_QUEUE_RETRIES times.
 */
export function classifyNxtFailure(
  message: string,
  error?: string
): FailureClassification {
  const haystack = `${message || ""} ${error || ""}`.toLowerCase();
  for (const pattern of PERMANENT_ERROR_PATTERNS) {
    if (haystack.includes(pattern)) {
      return "permanent";
    }
  }
  return "transient";
}

/**
 * Computes human-paced wait time (5-12s) strictly between rapid burst recharges.
 * Returns 0ms for normal single payments when >=12s has passed since last recharge.
 */
export function computePacingDelayMs(
  lastRechargeMs: number,
  nowMs: number,
  randomFn: () => number = Math.random
): number {
  if (!Number.isFinite(lastRechargeMs) || lastRechargeMs <= 0) {
    return 0;
  }
  const r = Math.min(0.999999, Math.max(0, randomFn()));
  const targetGapMs =
    MIN_SPACING_MS + Math.floor(r * (MAX_SPACING_MS - MIN_SPACING_MS + 1));
  const elapsed = Math.max(0, nowMs - lastRechargeMs);
  return Math.max(0, targetGapMs - elapsed);
}

/**
 * Exponential + jittered retry backoff:
 * Retry 1 -> 30-45s, Retry 2 -> 120-150s, Retry 3 -> stop (manual action needed).
 */
export function computeRetryBackoffMs(
  nextRetryCount: number,
  randomFn: () => number = Math.random
): number {
  const r = Math.min(0.999999, Math.max(0, randomFn()));
  if (nextRetryCount <= 1) {
    return 30_000 + Math.floor(r * 15_000);
  }
  return 120_000 + Math.floor(r * 30_000);
}

/**
 * Pure state-machine transition for failed queue items (O(1) time & space).
 */
export function decideNextQueueState(params: {
  currentRetryCount: number;
  message: string;
  error?: string;
  nowMs: number;
  randomFn?: () => number;
}): {
  nextStatus: "retry_wait" | "manual_action_needed";
  retryCount: number;
  nextRunAtMs: number;
  classification: FailureClassification;
} {
  const classification = classifyNxtFailure(params.message, params.error);
  const nextRetry = Math.max(0, Math.floor(params.currentRetryCount)) + 1;

  if (classification === "permanent" || nextRetry >= MAX_QUEUE_RETRIES) {
    return {
      nextStatus: "manual_action_needed",
      retryCount: nextRetry,
      nextRunAtMs: params.nowMs,
      classification,
    };
  }

  const backoff = computeRetryBackoffMs(nextRetry, params.randomFn);
  return {
    nextStatus: "retry_wait",
    retryCount: nextRetry,
    nextRunAtMs: params.nowMs + backoff,
    classification,
  };
}

/**
 * Checks whether an operator lease lock is free or expired (auto-heals dead workers).
 */
export function canAcquireOperatorLease(
  lockData: { lockedUntilMs?: number | null } | null | undefined,
  nowMs: number
): boolean {
  if (!lockData || !lockData.lockedUntilMs) return true;
  return lockData.lockedUntilMs <= nowMs;
}

function toMillis(val: any, fallback = 0): number {
  if (!val) return fallback;
  if (typeof val.toMillis === "function") return val.toMillis();
  if (val instanceof Date) return val.getTime();
  if (typeof val === "number" && Number.isFinite(val)) return val;
  return fallback;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decryptCachedCookie(
  encrypted: unknown,
  expiresAt: unknown,
  nowMs: number
): string | undefined {
  if (typeof encrypted !== "string" || !encrypted) return undefined;
  const expMs = toMillis(expiresAt, 0);
  if (expMs <= nowMs) return undefined;
  try {
    const parsed = decryptSecretJson<{ cookie?: string }>(encrypted);
    return parsed?.cookie?.trim() || undefined;
  } catch {
    return undefined;
  }
}

function encryptCachedCookie(cookie: string): string | null {
  const clean = cookie.trim();
  if (!clean) return null;
  try {
    return encryptSecretJson({ cookie: clean });
  } catch {
    return null;
  }
}

export async function enqueueNxtRechargeJob(params: {
  paymentDocId: string;
  adminId: string;
  customerId: string;
  customerName: string;
  stbId?: string;
  packageId: string;
  packageName?: string;
  orderId: string;
  amountPaid: number;
  reason?: string;
}): Promise<void> {
  const adminDb = getAdminDb();
  const paySnap = await adminDb
    .collection("payments")
    .doc(params.paymentDocId)
    .get()
    .catch(() => null);
  const payStatus = String(paySnap?.data()?.nxtFulfillmentStatus || "");
  if (
    payStatus === "completed" ||
    payStatus === "processing" ||
    payStatus === "skipped_due_remaining"
  ) {
    return;
  }

  const queueRef = adminDb
    .collection("pending_nxt_activations")
    .doc(params.paymentDocId);
  const now = AdminTimestamp.now();

  await adminDb.runTransaction(async (tx) => {
    const existing = await tx.get(queueRef);
    const existingData = existing.data() || {};
    const existingStatus = String(existingData.status || "");

    if (existing.exists && existingStatus === "processing") {
      return;
    }
    if (existing.exists && existingStatus === "resolved") {
      return;
    }
    if (existing.exists) {
      // Preserve retryCount if already enqueued, update missing metadata cleanly
      tx.update(queueRef, {
        adminId: params.adminId || String(existingData.adminId || ""),
        stbId: params.stbId || String(existingData.stbId || ""),
        packageName: params.packageName || String(existingData.packageName || ""),
        updatedAt: now,
      });
      return;
    }

    tx.set(queueRef, {
      adminId: params.adminId,
      customerId: params.customerId,
      customerName: params.customerName,
      stbId: params.stbId || "",
      packageId: params.packageId,
      packageName: params.packageName || "",
      orderId: params.orderId,
      amountPaid: params.amountPaid,
      status: "queued",
      retryCount: 0,
      nextRunAt: now,
      reason:
        params.reason ||
        "Payment confirmed; queued for sequential MSO box activation.",
      createdAt: now,
      updatedAt: now,
    });
  });
}

async function acquireOperatorLease(
  adminId: string,
  ownerId: string,
  nowMs: number
): Promise<{
  acquired: boolean;
  lastRechargeAtMs: number;
  cachedCookie?: string;
}> {
  const adminDb = getAdminDb();
  const lockRef = adminDb.collection("operator_nxt_locks").doc(adminId);

  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(lockRef);
    const data = snap.data() || {};
    const lockedUntilMs = toMillis(data.lockedUntil, 0);

    if (!canAcquireOperatorLease({ lockedUntilMs }, nowMs)) {
      return { acquired: false, lastRechargeAtMs: 0 };
    }

    const lastRechargeAtMs = toMillis(data.lastRechargeAt, 0);
    const cachedCookie = decryptCachedCookie(
      data.cachedCookieEnc,
      data.cookieExpiresAt,
      nowMs
    );

    tx.set(
      lockRef,
      {
        lockOwner: ownerId,
        lockedUntil: AdminTimestamp.fromMillis(nowMs + LEASE_TTL_MS),
        updatedAt: AdminTimestamp.fromMillis(nowMs),
      },
      { merge: true }
    );

    return { acquired: true, lastRechargeAtMs, cachedCookie };
  });
}

async function refreshAndPersistOperatorLockState(params: {
  adminId: string;
  ownerId: string;
  extendLeaseMs?: number;
  lastRechargeAtMs?: number;
  sessionCookie?: string;
}) {
  const adminDb = getAdminDb();
  const lockRef = adminDb.collection("operator_nxt_locks").doc(params.adminId);
  const nowMs = Date.now();
  const updates: Record<string, any> = {
    updatedAt: AdminTimestamp.fromMillis(nowMs),
  };

  if (params.extendLeaseMs) {
    updates.lockedUntil = AdminTimestamp.fromMillis(nowMs + params.extendLeaseMs);
  }
  if (params.lastRechargeAtMs) {
    updates.lastRechargeAt = AdminTimestamp.fromMillis(params.lastRechargeAtMs);
  }
  if (params.sessionCookie) {
    const enc = encryptCachedCookie(params.sessionCookie);
    if (enc) {
      updates.cachedCookieEnc = enc;
      updates.cookieExpiresAt = AdminTimestamp.fromMillis(nowMs + COOKIE_TTL_MS);
    }
  }

  await lockRef.set({ lockOwner: params.ownerId, ...updates }, { merge: true }).catch(() => {});
}

async function releaseOperatorLease(adminId: string, ownerId: string): Promise<void> {
  const adminDb = getAdminDb();
  const lockRef = adminDb.collection("operator_nxt_locks").doc(adminId);
  await adminDb
    .runTransaction(async (tx) => {
      const snap = await tx.get(lockRef);
      if (!snap.exists) return;
      if (snap.data()?.lockOwner === ownerId) {
        tx.update(lockRef, {
          lockedUntil: AdminTimestamp.fromMillis(0),
          updatedAt: AdminTimestamp.now(),
        });
      }
    })
    .catch(() => {});
}

function mapDocToQueuedJob(
  docSnap: FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot
): QueuedNxtJob {
  const d = docSnap.data() || {};
  const createdMs = toMillis(d.createdAt, Date.now());
  return {
    id: docSnap.id,
    adminId: String(d.adminId || ""),
    customerId: String(d.customerId || ""),
    customerName: String(d.customerName || "Customer"),
    stbId: String(d.stbId || ""),
    packageId: String(d.packageId || ""),
    packageName: String(d.packageName || ""),
    orderId: String(d.orderId || ""),
    amountPaid: Number(d.amountPaid ?? 0),
    status: (String(d.status || "queued") as QueueJobStatus),
    retryCount: Number(d.retryCount ?? 0),
    nextRunAtMs: toMillis(d.nextRunAt, createdMs),
    createdAtMs: createdMs,
    reason: d.reason ? String(d.reason) : undefined,
  };
}

/**
 * Pops strictly 1 eligible job (`limit(1)` O(log Q_a)) for `adminId`.
 * Automatically falls back to single-field `adminId` query if composite index is not deployed yet.
 */
async function peekNextEligibleJobForOperator(
  adminId: string,
  nowMs: number
): Promise<QueuedNxtJob | null> {
  const adminDb = getAdminDb();
  try {
    const snap = await adminDb
      .collection("pending_nxt_activations")
      .where("adminId", "==", adminId)
      .where("status", "in", ["queued", "retry_wait"])
      .where("nextRunAt", "<=", AdminTimestamp.fromMillis(nowMs))
      .orderBy("nextRunAt", "asc")
      .limit(1)
      .get();

    if (!snap.empty) {
      return mapDocToQueuedJob(snap.docs[0]);
    }
    return null;
  } catch (err: any) {
    const msg = String(err?.message || "");
    if (err?.code !== 9 && !msg.includes("requires an index") && !msg.includes("FAILED_PRECONDITION")) {
      throw err;
    }

    // Zero-downtime fallback before Firestore composite indexes finish building
    const fallbackSnap = await adminDb
      .collection("pending_nxt_activations")
      .where("adminId", "==", adminId)
      .limit(25)
      .get();

    const eligible = fallbackSnap.docs
      .map(mapDocToQueuedJob)
      .filter(
        (j) =>
          (j.status === "queued" || j.status === "retry_wait" || j.status === "pending") &&
          j.nextRunAtMs <= nowMs
      )
      .sort((a, b) => a.nextRunAtMs - b.nextRunAtMs || a.createdAtMs - b.createdAtMs);

    return eligible[0] || null;
  }
}

async function triggerContinuationDrain(adminId: string): Promise<void> {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (!secret) return;
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");
  if (!baseUrl) return;

  await fetch(`${baseUrl}/api/nxt-queue/drain`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-cron-secret": secret,
    },
    body: JSON.stringify({ adminId }),
    signal: AbortSignal.timeout(3000),
  }).catch(() => {});
}

/**
 * Acquires the per-operator lease and drains eligible jobs sequentially (`1` at a time per operator,
 * randomized 5-12s delay only when needed between rapid consecutive recharges).
 * Operators never block one another.
 */
export async function drainOperatorNxtQueue(
  adminId: string,
  options: {
    targetPaymentDocId?: string;
    maxDrainMs?: number;
    source?: "checkout_verify" | "webhook" | "cron" | "manual_retry";
  } = {}
): Promise<DrainOutcome> {
  const cleanAdminId = adminId.trim();
  if (!cleanAdminId) {
    return { acquired: false, processed: 0, succeeded: 0, failed: 0, hasMoreRemaining: false };
  }

  const ownerId = crypto.randomUUID();
  const startMs = Date.now();
  const maxDrainMs = options.maxDrainMs ?? DEFAULT_MAX_DRAIN_MS;
  const lease = await acquireOperatorLease(cleanAdminId, ownerId, startMs);

  if (!lease.acquired) {
    return { acquired: false, processed: 0, succeeded: 0, failed: 0, hasMoreRemaining: true };
  }

  const adminDb = getAdminDb();
  let lastRechargeAtMs = lease.lastRechargeAtMs;
  let activeCookie = lease.cachedCookie;
  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  let hasMoreRemaining = false;
  let targetOutcome: ExecuteSelfRechargeOutcome | undefined;

  try {
    while (true) {
      const elapsedTotal = Date.now() - startMs;
      if (processed > 0 && elapsedTotal >= maxDrainMs) {
        const peekMore = await peekNextEligibleJobForOperator(cleanAdminId, Date.now());
        hasMoreRemaining = Boolean(peekMore);
        break;
      }

      const job = await peekNextEligibleJobForOperator(cleanAdminId, Date.now());
      if (!job) {
        hasMoreRemaining = false;
        break;
      }

      // Compute burst pacing delay (0ms for standalone single payment, 5-12s between rapid bursts)
      const waitMs = computePacingDelayMs(lastRechargeAtMs, Date.now());
      if (waitMs > 0) {
        if (elapsedTotal + waitMs > maxDrainMs && processed > 0) {
          hasMoreRemaining = true;
          break;
        }
        await sleep(waitMs);
      }

      // Mark queue item as processing (atomic guard) & refresh operator lease TTL
      const jobRef = adminDb.collection("pending_nxt_activations").doc(job.id);
      const claimed = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(jobRef);
        if (!snap.exists) return false;
        const st = String(snap.data()?.status || "");
        if (st === "processing" || st === "resolved") return false;
        tx.update(jobRef, {
          status: "processing",
          lockedBy: ownerId,
          updatedAt: AdminTimestamp.now(),
        });
        return true;
      });
      if (!claimed) continue;

      await refreshAndPersistOperatorLockState({
        adminId: cleanAdminId,
        ownerId,
        extendLeaseMs: LEASE_TTL_MS,
      });

      processed++;
      let outcome: ExecuteSelfRechargeOutcome;
      try {
        outcome = await executeSelfRechargeFulfillment({
          paymentDocId: job.id,
          customerDocId: job.customerId,
          packageId: job.packageId,
          amountPaid: job.amountPaid,
          cachedCookie: activeCookie,
          managedByQueue: true,
        });
      } catch (err: any) {
        outcome = {
          nxtActivated: false,
          nxtMessage: err?.message || "Unexpected NXT queue execution error.",
          finalBalance: 0,
          errorDetail: String(err?.message || err),
        };
      }

      const finishMs = Date.now();
      lastRechargeAtMs = finishMs;
      if (outcome.sessionCookie) {
        activeCookie = outcome.sessionCookie;
      }

      await refreshAndPersistOperatorLockState({
        adminId: cleanAdminId,
        ownerId,
        lastRechargeAtMs: finishMs,
        sessionCookie: outcome.sessionCookie,
      });

      if (job.id === options.targetPaymentDocId) {
        targetOutcome = outcome;
      }

      if (outcome.nxtActivated || outcome.alreadyFulfilled || outcome.skippedDueRemaining) {
        succeeded++;
        await jobRef.delete().catch(() => {});
      } else {
        failed++;
        const nextState = decideNextQueueState({
          currentRetryCount: job.retryCount,
          message: outcome.nxtMessage,
          error: outcome.errorDetail,
          nowMs: finishMs,
        });

        await jobRef
          .update({
            status: nextState.nextStatus,
            retryCount: nextState.retryCount,
            nextRunAt: AdminTimestamp.fromMillis(nextState.nextRunAtMs),
            reason: outcome.nxtMessage,
            lastError: outcome.errorDetail || outcome.nxtMessage,
            lockedBy: null,
            updatedAt: AdminTimestamp.fromMillis(finishMs),
          })
          .catch(() => {});

        if (nextState.nextStatus === "manual_action_needed") {
          await logSystemEvent({
            level: "critical",
            category: "nxt",
            source: `/api/nxt-queue/${options.source || "worker"}`,
            message: `Manual action needed for ${job.customerName} (₹${job.amountPaid}): ${outcome.nxtMessage}`,
            adminId: cleanAdminId,
            customerId: job.customerId,
            orderId: job.orderId,
            paymentId: job.id,
            metadata: {
              retryCount: nextState.retryCount,
              classification: nextState.classification,
              packageId: job.packageId,
            },
          });
        }
      }
    }
  } finally {
    await releaseOperatorLease(cleanAdminId, ownerId);
  }

  if (hasMoreRemaining) {
    await triggerContinuationDrain(cleanAdminId);
  }

  return {
    acquired: true,
    processed,
    succeeded,
    failed,
    hasMoreRemaining,
    targetOutcome,
  };
}

/**
 * Enqueues a payment recharge job in O(1) and tries to acquire this operator's drain lease.
 * If another request is already draining this operator, returns gracefully in <30ms.
 */
export async function enqueueAndDrainOperatorQueue(params: {
  paymentDocId: string;
  customerDocId: string;
  customerName?: string;
  stbId?: string;
  packageId: string;
  packageName?: string;
  amountPaid: number;
  adminId: string;
  orderId: string;
  cfPaymentId?: string;
  source: "checkout_verify" | "webhook";
  reason?: string;
}): Promise<DrainOutcome> {
  const adminDb = getAdminDb();
  let resolvedAdminId = params.adminId.trim();
  let resolvedName = params.customerName || "Customer";
  let resolvedStb = params.stbId || "";

  if (!resolvedAdminId || !resolvedStb) {
    const custSnap = await adminDb
      .collection("customers")
      .doc(params.customerDocId)
      .get()
      .catch(() => null);
    if (custSnap?.exists) {
      const cd = custSnap.data() || {};
      resolvedAdminId = resolvedAdminId || String(cd.adminId || cd.userId || "").trim();
      resolvedName = params.customerName || String(cd.name || "Customer");
      resolvedStb = resolvedStb || String(cd.stbId || "").trim();
    }
  }

  if (!resolvedAdminId) {
    return { acquired: false, processed: 0, succeeded: 0, failed: 0, hasMoreRemaining: false };
  }

  await enqueueNxtRechargeJob({
    paymentDocId: params.paymentDocId,
    adminId: resolvedAdminId,
    customerId: params.customerDocId,
    customerName: resolvedName,
    stbId: resolvedStb,
    packageId: params.packageId,
    packageName: params.packageName,
    orderId: params.orderId,
    amountPaid: params.amountPaid,
    reason: params.reason,
  });

  return drainOperatorNxtQueue(resolvedAdminId, {
    targetPaymentDocId: params.paymentDocId,
    source: params.source,
  });
}

/**
 * Safety sweeper (invoked by 15-min Vercel Cron or manual drain) that picks due `queued`
 * and `retry_wait` items across operators and drains each operator lane in parallel.
 */
export async function sweepDueNxtQueueJobs(options: {
  onlyAdminId?: string;
  maxOperators?: number;
} = {}): Promise<{
  operatorsTriggered: number;
  totalProcessed: number;
  totalSucceeded: number;
  totalFailed: number;
}> {
  if (options.onlyAdminId) {
    const res = await drainOperatorNxtQueue(options.onlyAdminId, { source: "cron" });
    return {
      operatorsTriggered: res.acquired ? 1 : 0,
      totalProcessed: res.processed,
      totalSucceeded: res.succeeded,
      totalFailed: res.failed,
    };
  }

  const adminDb = getAdminDb();
  const nowMs = Date.now();
  let docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];

  try {
    const snap = await adminDb
      .collection("pending_nxt_activations")
      .where("status", "in", ["queued", "retry_wait"])
      .where("nextRunAt", "<=", AdminTimestamp.fromMillis(nowMs))
      .limit(50)
      .get();
    docs = snap.docs;
  } catch (err: any) {
    const msg = String(err?.message || "");
    if (err?.code !== 9 && !msg.includes("requires an index") && !msg.includes("FAILED_PRECONDITION")) {
      throw err;
    }
    const fallback = await adminDb
      .collection("pending_nxt_activations")
      .where("status", "in", ["queued", "retry_wait", "pending"])
      .limit(50)
      .get();
    docs = fallback.docs.filter((d) => toMillis(d.data()?.nextRunAt, 0) <= nowMs);
  }

  // Also rescue stuck "processing" items whose lock expired (>90s old)
  const stuckCutoff = AdminTimestamp.fromMillis(nowMs - 90_000);
  const stuckSnap = await adminDb
    .collection("pending_nxt_activations")
    .where("status", "==", "processing")
    .where("updatedAt", "<=", stuckCutoff)
    .limit(10)
    .get()
    .catch(() => null);

  if (stuckSnap && !stuckSnap.empty) {
    for (const s of stuckSnap.docs) {
      await s.ref.update({
        status: "retry_wait",
        nextRunAt: AdminTimestamp.fromMillis(nowMs),
        updatedAt: AdminTimestamp.fromMillis(nowMs),
      }).catch(() => {});
      docs.push(s);
    }
  }

  const uniqueAdmins = new Set<string>();
  for (const d of docs) {
    const aid = String(d.data()?.adminId || "").trim();
    if (aid) uniqueAdmins.add(aid);
  }

  const targetAdmins = Array.from(uniqueAdmins).slice(0, options.maxOperators ?? 10);
  const results = await Promise.all(
    targetAdmins.map((aid) => drainOperatorNxtQueue(aid, { source: "cron" }))
  );

  return {
    operatorsTriggered: results.filter((r) => r.acquired).length,
    totalProcessed: results.reduce((acc, r) => acc + r.processed, 0),
    totalSucceeded: results.reduce((acc, r) => acc + r.succeeded, 0),
    totalFailed: results.reduce((acc, r) => acc + r.failed, 0),
  };
}

/**
 * Manual 1-click retry from SuperAdmin / Operator dashboard.
 * Resets retryCount to 0 and immediately drains that operator's queue safely through the lock.
 */
export async function retryQueueItemNow(
  paymentDocId: string,
  callerAdminId?: string
): Promise<{
  triggered: boolean;
  activated: boolean;
  message: string;
}> {
  const adminDb = getAdminDb();
  const jobRef = adminDb.collection("pending_nxt_activations").doc(paymentDocId);
  const snap = await jobRef.get();
  if (!snap.exists) {
    return {
      triggered: false,
      activated: false,
      message: "Queue record not found (may already be completed).",
    };
  }

  const data = snap.data() || {};
  const jobAdminId = String(data.adminId || "").trim();
  if (callerAdminId && jobAdminId !== callerAdminId) {
    throw new Error("Forbidden: Queue item belongs to another operator.");
  }

  const now = AdminTimestamp.now();
  await jobRef.update({
    status: "queued",
    retryCount: 0,
    nextRunAt: now,
    updatedAt: now,
  });

  // Also reset failed payment status so executeSelfRechargeFulfillment can acquire cleanly
  await adminDb
    .collection("payments")
    .doc(paymentDocId)
    .update({
      nxtFulfillmentStatus: "retry_requested",
    })
    .catch(() => {});

  const drain = await drainOperatorNxtQueue(jobAdminId, {
    targetPaymentDocId: paymentDocId,
    source: "manual_retry",
  });

  if (!drain.acquired) {
    return {
      triggered: true,
      activated: false,
      message: "Item re-queued! Operator queue is currently busy and will process it automatically in seconds.",
    };
  }

  return {
    triggered: true,
    activated: Boolean(drain.targetOutcome?.nxtActivated),
    message:
      drain.targetOutcome?.nxtMessage ||
      "Queue processed cleanly.",
  };
}
