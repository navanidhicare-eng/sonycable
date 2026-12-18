import crypto from "crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { normalizeVendorKycStatus } from "@/lib/cashfree/easy-split-client";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { recordVerifiedGatewayPayment } from "@/lib/payments/ledger-recorder";
import { canTransitionOrderStatus } from "@/lib/payments/order-state";
import { runRechargeAndUpdateQueue } from "@/lib/payments/reconcile-order";
import { PaymentValidationError } from "@/lib/payments/types";
import { logSystemEvent } from "@/lib/system-logger";

export const WEBHOOK_REPLAY_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Validates Cashfree `x-webhook-timestamp` (Unix seconds or Unix ms) against a 5-minute replay window.
 */
export function verifyWebhookTimestampWithinWindow(
  rawTimestamp: string,
  nowMs = Date.now(),
  maxSkewMs = WEBHOOK_REPLAY_WINDOW_MS
): { valid: boolean; reason?: string; timestampMs?: number } {
  const cleaned = String(rawTimestamp || "").trim();
  if (!/^\d{10,13}$/.test(cleaned)) {
    return { valid: false, reason: "Missing or malformed webhook timestamp." };
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { valid: false, reason: "Invalid webhook timestamp." };
  }
  const tsMs = cleaned.length <= 10 ? num * 1000 : num;
  if (Math.abs(nowMs - tsMs) > maxSkewMs) {
    return { valid: false, reason: "Webhook timestamp expired (possible replay attack)." };
  }
  return { valid: true, timestampMs: tsMs };
}

/**
 * Verifies Cashfree HMAC-SHA256 over `${timestamp}${rawBody}` BEFORE JSON parsing,
 * using constant-time comparison and a 5-minute timestamp replay check.
 */
export function verifyCashfreeRawWebhook(params: {
  rawBody: string;
  signature: string;
  timestamp: string;
  candidateSecrets: string[];
  nowMs?: number;
}): { valid: boolean; reason?: string } {
  const { rawBody, signature, timestamp, candidateSecrets, nowMs = Date.now() } = params;
  const secrets = candidateSecrets.map((s) => s.trim()).filter(Boolean);

  if (secrets.length === 0) {
    throw new PaymentValidationError("Cashfree webhook secret is not configured.", 500);
  }

  const tsCheck = verifyWebhookTimestampWithinWindow(timestamp, nowMs);
  if (!tsCheck.valid) {
    return { valid: false, reason: tsCheck.reason };
  }

  if (!signature || !rawBody) {
    return { valid: false, reason: "Missing webhook signature or payload." };
  }

  const signedPayload = `${timestamp.trim()}${rawBody}`;
  let providedBuf: Buffer;
  try {
    providedBuf = Buffer.from(signature.trim(), "base64");
  } catch {
    return { valid: false, reason: "Malformed signature encoding." };
  }

  for (const secret of secrets) {
    const expectedB64 = crypto
      .createHmac("sha256", secret)
      .update(signedPayload, "utf8")
      .digest("base64");
    const expectedBuf = Buffer.from(expectedB64, "base64");
    if (
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return { valid: true };
    }
  }

  return { valid: false, reason: "Invalid Cashfree webhook signature." };
}

function getMasterWebhookSecrets(): string[] {
  return [
    process.env.CASHFREE_WEBHOOK_SECRET?.trim() || "",
    process.env.CASHFREE_SECRET_KEY?.trim() || "",
  ].filter(Boolean);
}

async function handlePaymentSuccessWebhook(event: Record<string, any>) {
  const order = event?.data?.order || {};
  const payment = event?.data?.payment || {};
  const orderId = String(order.order_id || "").trim();
  const cfPaymentId = String(payment.cf_payment_id || "").trim();
  const paymentStatus = String(payment.payment_status || "").trim().toUpperCase();

  if (!orderId || !cfPaymentId || paymentStatus !== "SUCCESS") {
    return { received: true, ignored: true };
  }

  const adminDb = getAdminDb();
  const intentRef = adminDb.collection("payment_intents").doc(orderId);
  const intentSnap = await intentRef.get().catch(() => null);
  const intentData = intentSnap?.exists ? intentSnap.data() || null : null;

  const customerDocId = String(
    intentData?.customerDocId || order.order_tags?.customerDocId || ""
  ).trim();
  if (!customerDocId) {
    return { received: true, skipped: "Missing customerDocId" };
  }

  // Strict idempotency: if order already PAID/SETTLED, acknowledge immediately with 200 OK
  if (
    intentData &&
    (intentData.status === "PAID" || intentData.status === "SETTLED")
  ) {
    return { received: true, idempotent: true, orderId, status: intentData.status };
  }

  const amountInRupees = Number(payment.payment_amount ?? order.order_amount ?? 0);
  const method = String(payment.payment_group || "UPI").toUpperCase();
  const splitBreakdown =
    intentData?.splitMode === "easy_split"
      ? {
          grossAmount: Number(intentData.grossAmount ?? amountInRupees),
          platformCommission: Number(intentData.platformCommission ?? 0),
          operatorShare: Number(intentData.operatorShare ?? amountInRupees),
          vendorId: String(intentData.vendorId || ""),
        }
      : undefined;

  const recorded = await recordVerifiedGatewayPayment({
    provider: "cashfree",
    paymentId: cfPaymentId,
    orderId,
    customerDocId,
    amountInRupees,
    method,
    source: "webhook",
    splitBreakdown,
  });

  const now = AdminTimestamp.now();
  const packageId =
    intentData?.mode === "recharge" &&
    String(intentData?.customerDocId || "") === customerDocId &&
    intentData?.packageId
      ? String(intentData.packageId)
      : "";

  if (intentSnap?.exists) {
    await adminDb.runTransaction(async (tx) => {
      const fresh = await tx.get(intentRef);
      if (canTransitionOrderStatus(fresh.data()?.status, "PAID")) {
        tx.update(intentRef, {
          status: "PAID",
          cfPaymentId,
          paidAt: now,
          updatedAt: now,
        });
      }
    });
  }

  // Enqueue MSO recharge cleanly and execute asynchronously AFTER HTTP 200 OK via Next.js after().
  // Because `executeSelfRechargeFulfillment` holds an atomic Firestore transaction lock on
  // `payments/{paymentDocId}`, concurrent browser `/api/payments/verify` calls can never double-recharge.
  if (packageId) {
    if (!recorded.alreadyRecorded) {
      await adminDb
        .collection("pending_nxt_activations")
        .doc(recorded.paymentDocId)
        .set(
          {
            adminId: String(intentData?.adminId || ""),
            customerId: customerDocId,
            customerName: recorded.customerName,
            stbId: String(intentData?.stbId || ""),
            packageId,
            packageName: String(intentData?.packageName || ""),
            orderId,
            amountPaid: recorded.amountPaid,
            status: "queued",
            reason: "Payment confirmed via webhook; activating MSO box automatically.",
            createdAt: now,
          },
          { merge: true }
        )
        .catch(() => {});
    }

    const adminId = String(intentData?.adminId || "");
    const paymentDocId = recorded.paymentDocId;
    const amountPaid = recorded.amountPaid;
    try {
      after(async () => {
        try {
          await runRechargeAndUpdateQueue({
            paymentDocId,
            customerDocId,
            packageId,
            amountPaid,
            adminId,
            orderId,
            cfPaymentId,
            source: "webhook",
          });
        } catch {
          // Errors already logged inside runRechargeAndUpdateQueue
        }
      });
    } catch {
      // Safe fallback when invoked outside a Next.js request lifecycle (e.g. unit tests)
    }
  }

  return {
    received: true,
    idempotent: recorded.alreadyRecorded,
    orderId,
    paymentDocId: recorded.paymentDocId,
    amountPaid: recorded.amountPaid,
  };
}

async function handlePaymentFailedWebhook(event: Record<string, any>) {
  const orderId = String(event?.data?.order?.order_id || "").trim();
  if (!orderId) return { received: true, ignored: true };

  const adminDb = getAdminDb();
  const intentRef = adminDb.collection("payment_intents").doc(orderId);
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(intentRef);
    if (!snap.exists) return;
    // One-way state machine: ignore out-of-order FAILED arriving after PAID/SETTLED
    if (canTransitionOrderStatus(snap.data()?.status, "FAILED")) {
      tx.update(intentRef, {
        status: "FAILED",
        updatedAt: AdminTimestamp.now(),
      });
    }
  });
  return { received: true, eventType: event?.type || "PAYMENT_FAILED" };
}

async function findTenantByVendorId(vendorId: string) {
  const cleanVendorId = vendorId.trim();
  if (!cleanVendorId) return null;
  const adminDb = getAdminDb();
  const snap = await adminDb
    .collection("tenants")
    .where("cashfreeVendorId", "==", cleanVendorId)
    .limit(1)
    .get();
  if (!snap.empty) return snap.docs[0];

  // Fallback check if vendor_id starts with `ck_<adminId>`
  if (cleanVendorId.startsWith("ck_")) {
    const guessedId = cleanVendorId.slice(3);
    const direct = await adminDb.collection("tenants").doc(guessedId).get();
    if (direct.exists) return direct;
  }
  return null;
}

async function handleVendorStatusWebhook(event: Record<string, any>) {
  const data = event?.data || {};
  const vendorId = String(data.merchant_vendor_id || data.vendor_id || "").trim();
  const rawStatus = String(data.updated_status || data.status || "").trim();
  if (!vendorId || !rawStatus) return { received: true, ignored: true };

  const tenantDoc = await findTenantByVendorId(vendorId);
  if (!tenantDoc) {
    return { received: true, skipped: `Unknown vendor ${vendorId}` };
  }

  const nextStatus = normalizeVendorKycStatus(rawStatus);
  const collectionEnabled = nextStatus === "ACTIVE";
  const adminId = tenantDoc.id;

  await tenantDoc.ref.update({
    vendorKycStatus: nextStatus,
    onlineCollectionEnabled: collectionEnabled,
    vendorSyncedAt: AdminTimestamp.now(),
    updatedAt: AdminTimestamp.now(),
  });

  if (!collectionEnabled) {
    await logSystemEvent({
      level: nextStatus === "BLOCKED" ? "critical" : "warn",
      category: "payment",
      source: "/api/cashfree-webhook",
      message: `Cashfree vendor status changed to ${rawStatus} -> online collections paused.`,
      adminId,
      metadata: { vendorId, rawStatus, normalizedStatus: nextStatus },
    });
  }

  return { received: true, vendorId, vendorKycStatus: nextStatus, onlineCollectionEnabled: collectionEnabled };
}

async function handleVendorSettlementWebhook(event: Record<string, any>, eventType: string) {
  const s = event?.data?.settlement || event?.data || {};
  const vendorId = String(s.vendor_id || s.merchant_vendor_id || "").trim();
  const settlementStatus = String(s.status || "").trim().toUpperCase();
  const isFailure =
    eventType.includes("FAILED") ||
    eventType.includes("REVERSED") ||
    settlementStatus === "FAILED" ||
    settlementStatus === "REVERSED";

  if (!vendorId) return { received: true, ignored: true };
  const tenantDoc = await findTenantByVendorId(vendorId);
  if (!tenantDoc) return { received: true, skipped: `Unknown vendor ${vendorId}` };

  const adminId = tenantDoc.id;
  const adminDb = getAdminDb();
  const now = AdminTimestamp.now();
  const settlementId = String(s.settlement_id || "").trim() || `batch_${Date.now()}`;
  const settlementAmount = Number(s.settlement_amount ?? s.vendor_transaction_amount ?? 0);
  const amountSettled = Number(s.amount_settled ?? (isFailure ? 0 : settlementAmount));
  const serviceCharge = Number(s.service_charge ?? 0);
  const serviceTax = Number(s.service_tax ?? 0);
  const adjustment = Number(s.adjustment ?? 0);
  const utr = s.utr ? String(s.utr).trim() : null;
  const resolvedStatus = settlementStatus || (isFailure ? "FAILED" : eventType.replace("VENDOR_SETTLEMENT_", "") || "INITIATED");

  await adminDb
    .collection("vendor_settlements")
    .doc(`${vendorId}_${settlementId}`)
    .set(
      {
        adminId,
        vendorId,
        settlementId,
        utr,
        status: resolvedStatus,
        eventType,
        settlementAmount: Number.isFinite(settlementAmount) ? settlementAmount : 0,
        amountSettled: Number.isFinite(amountSettled) ? amountSettled : 0,
        serviceCharge: Number.isFinite(serviceCharge) ? serviceCharge : 0,
        serviceTax: Number.isFinite(serviceTax) ? serviceTax : 0,
        adjustment: Number.isFinite(adjustment) ? adjustment : 0,
        reason: s.reason ? String(s.reason) : null,
        settledOn: s.settled_on ? String(s.settled_on) : null,
        settlementInitiatedOn: s.settlement_initiated_on ? String(s.settlement_initiated_on) : null,
        paymentFrom: s.payment_from ? String(s.payment_from) : null,
        paymentTill: s.payment_till ? String(s.payment_till) : null,
        updatedAt: now,
      },
      { merge: true }
    );

  if (isFailure) {
    await tenantDoc.ref.update({
      onlineCollectionEnabled: false,
      lastSettlementStatus: resolvedStatus,
      lastSettlementFailureReason: String(s.reason || "Vendor settlement failed"),
      updatedAt: now,
    });
    await logSystemEvent({
      level: "critical",
      category: "payment",
      source: "/api/cashfree-webhook",
      message: `Vendor settlement failed (${resolvedStatus}): online collections paused.`,
      adminId,
      metadata: {
        vendorId,
        settlementId,
        utr,
        reason: s.reason || null,
      },
    });
  } else {
    await tenantDoc.ref.update({
      lastSettlementStatus: resolvedStatus,
      lastSettlementUtr: utr,
      lastSettlementAmount: Number.isFinite(amountSettled) ? amountSettled : 0,
      lastSettlementAt: now,
      updatedAt: now,
    });
  }

  return { received: true, vendorId, settlementId, settlementStatus: resolvedStatus };
}

async function handleRefundStatusWebhook(event: Record<string, any>) {
  const refund = event?.data?.refund || {};
  const orderId = String(refund.order_id || "").trim();
  const refundStatus = String(refund.refund_status || "").trim().toUpperCase();
  if (!orderId) return { received: true, ignored: true };

  const adminDb = getAdminDb();
  const intentRef = adminDb.collection("payment_intents").doc(orderId);
  const snap = await intentRef.get().catch(() => null);
  if (snap?.exists) {
    await intentRef.update({
      refundStatus,
      refundId: String(refund.refund_id || refund.cf_refund_id || ""),
      refundAmount: Number(refund.refund_amount ?? 0),
      updatedAt: AdminTimestamp.now(),
    });
  }

  await logSystemEvent({
    level: "warn",
    category: "webhook",
    source: "/api/cashfree-webhook",
    message: `Refund ${refundStatus || "UPDATE"} (₹${Number(refund.refund_amount ?? 0)}) for order ${orderId}`,
    adminId: snap?.exists ? String(snap.data()?.adminId || "") : undefined,
    orderId,
    paymentId: refund.cf_payment_id ? String(refund.cf_payment_id) : undefined,
  });

  return { received: true, orderId, refundStatus };
}

/**
 * HTTP entry point for Master Cashfree Easy Split & PG Webhooks.
 * Verifies raw-body signature + 5-min replay window BEFORE parsing JSON and responds under 500ms.
 */
export async function handleMasterCashfreeWebhookHttp(req: NextRequest): Promise<NextResponse> {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-webhook-signature") || "";
    const timestamp = req.headers.get("x-webhook-timestamp") || "";

    const check = verifyCashfreeRawWebhook({
      rawBody,
      signature,
      timestamp,
      candidateSecrets: getMasterWebhookSecrets(),
    });

    if (!check.valid) {
      await logSystemEvent({
        level: "warn",
        category: "security",
        source: "/api/cashfree-webhook",
        message: check.reason || "Rejected invalid Cashfree webhook.",
      });
      return NextResponse.json(
        { error: check.reason || "Invalid webhook signature." },
        { status: 400 }
      );
    }

    const event = JSON.parse(rawBody) as Record<string, any>;
    const eventType = String(event?.type || "").trim().toUpperCase();

    if (eventType === "PAYMENT_SUCCESS_WEBHOOK") {
      return NextResponse.json(await handlePaymentSuccessWebhook(event));
    }
    if (eventType === "PAYMENT_FAILED_WEBHOOK" || eventType === "PAYMENT_USER_DROPPED_WEBHOOK") {
      return NextResponse.json(await handlePaymentFailedWebhook(event));
    }
    if (eventType === "VENDOR_STATUS_UPDATE") {
      return NextResponse.json(await handleVendorStatusWebhook(event));
    }
    if (eventType.startsWith("VENDOR_SETTLEMENT")) {
      return NextResponse.json(await handleVendorSettlementWebhook(event, eventType));
    }
    if (eventType === "REFUND_STATUS_WEBHOOK") {
      return NextResponse.json(await handleRefundStatusWebhook(event));
    }

    return NextResponse.json({ received: true, ignored: eventType || "UNKNOWN" });
  } catch (err: any) {
    const status = err instanceof PaymentValidationError ? err.statusCode : 500;
    await logSystemEvent({
      level: status >= 500 ? "error" : "warn",
      category: "webhook",
      source: "/api/cashfree-webhook",
      message: err?.message || "Cashfree webhook processing error.",
    });
    return NextResponse.json(
      { error: err?.message || "Webhook processing failed." },
      { status }
    );
  }
}
