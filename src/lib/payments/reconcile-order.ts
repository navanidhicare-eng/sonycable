import {
  getCashfreeMasterOrder,
  getCashfreeMasterOrderPayments,
} from "@/lib/cashfree/easy-split-client";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { enqueueAndDrainOperatorQueue } from "@/lib/nxt/queue-worker";
import { resolveAuthoritativeRechargePackage } from "@/lib/payments/intent-validator";
import { recordVerifiedGatewayPayment } from "@/lib/payments/ledger-recorder";
import { canTransitionOrderStatus, OrderIntentStatus } from "@/lib/payments/order-state";
import { ExecuteSelfRechargeOutcome } from "@/lib/payments/self-recharge";
import { PaymentValidationError } from "@/lib/payments/types";

export interface ReconcileOrderOutcome {
  orderId: string;
  status: OrderIntentStatus;
  alreadyPaid: boolean;
  paymentId?: string;
  paymentDocId?: string;
  amountPaid?: number;
  customerPlatformFee?: number;
  grossAmount?: number;
  newBalance?: number;
  customerDocId: string;
  nxtActivated?: boolean;
  nxtQueued?: boolean;
  nxtMessage?: string;
  validity?: string;
}

export function shouldAttemptNxtFulfillment(params: {
  nxtFulfillmentStatus?: unknown;
  source: "checkout_verify" | "webhook";
  packageId: string;
}): boolean {
  if (!params.packageId) return false;
  const status = String(params.nxtFulfillmentStatus || "").trim().toLowerCase();
  if (
    status === "completed" ||
    status === "processing" ||
    status === "skipped_due_remaining"
  ) {
    return false;
  }
  // If webhook already ran and stored the payment without calling NXT (`status === ""`),
  // let `checkout_verify` fulfill NXT immediately when the customer returns to `/pay`.
  return !status || params.source === "checkout_verify";
}

export async function runRechargeAndUpdateQueue(params: {
  paymentDocId: string;
  customerDocId: string;
  packageId: string;
  amountPaid: number;
  adminId: string;
  orderId: string;
  cfPaymentId?: string;
  source: "checkout_verify" | "webhook";
  packageName?: string;
  stbId?: string;
}): Promise<ExecuteSelfRechargeOutcome & { nxtQueued?: boolean }> {
  const drain = await enqueueAndDrainOperatorQueue({
    paymentDocId: params.paymentDocId,
    customerDocId: params.customerDocId,
    stbId: params.stbId,
    packageId: params.packageId,
    packageName: params.packageName,
    amountPaid: params.amountPaid,
    adminId: params.adminId,
    orderId: params.orderId,
    cfPaymentId: params.cfPaymentId,
    source: params.source,
  });

  if (drain.targetOutcome) {
    return drain.targetOutcome;
  }

  // Another concurrent worker holds the operator lease right now; check if it already completed
  const adminDb = getAdminDb();
  const [paySnap, custSnap] = await Promise.all([
    adminDb.collection("payments").doc(params.paymentDocId).get().catch(() => null),
    adminDb.collection("customers").doc(params.customerDocId).get().catch(() => null),
  ]);
  const payData = paySnap?.data() || {};
  const finalBalance = Number(custSnap?.data()?.balanceAmount ?? 0);
  if (payData.nxtFulfillmentStatus === "completed") {
    return {
      nxtActivated: true,
      nxtMessage: String(payData.nxtFulfillmentMessage || "NXT Recharge successful."),
      validity: payData.nxtValidity ? String(payData.nxtValidity) : undefined,
      finalBalance,
    };
  }

  return {
    nxtActivated: false,
    nxtQueued: true,
    nxtMessage: `Payment ₹${params.amountPaid} confirmed! TV activation is processing — please keep your TV & Set-Top Box ON until activation completes.`,
    finalBalance,
  };
}

/**
 * Authoritatively checks Cashfree order + payment status for an Easy Split order,
 * enforces the monotonic order state machine, records ledger credit atomically,
 * and triggers NXT self-recharge fulfillment idempotently when applicable.
 */
export async function reconcileEasySplitOrder(
  orderId: string,
  source: "checkout_verify" | "webhook"
): Promise<ReconcileOrderOutcome> {
  const cleanOrderId = orderId.trim();
  if (!cleanOrderId) {
    throw new PaymentValidationError("Order ID is required.", 400);
  }

  const adminDb = getAdminDb();
  const intentRef = adminDb.collection("payment_intents").doc(cleanOrderId);
  const intentSnap = await intentRef.get();

  if (!intentSnap.exists) {
    throw new PaymentValidationError(`Order intent "${cleanOrderId}" not found.`, 404);
  }

  const intentData = intentSnap.data() || {};
  const customerDocId = String(intentData.customerDocId || "").trim();
  const adminId = String(intentData.adminId || "").trim();
  const currentStatus = String(intentData.status || "CREATED").toUpperCase() as OrderIntentStatus;

  if (currentStatus === "PAID" || currentStatus === "SETTLED") {
    const cfPid = intentData.cfPaymentId ? String(intentData.cfPaymentId) : undefined;
    const payDocId = cfPid ? `cf_${cfPid.replace(/[^a-zA-Z0-9_-]/g, "")}` : "";
    const [custSnap, paySnap] = await Promise.all([
      adminDb.collection("customers").doc(customerDocId).get(),
      payDocId ? adminDb.collection("payments").doc(payDocId).get().catch(() => null) : Promise.resolve(null),
    ]);
    const payData = paySnap?.exists ? paySnap.data() || {} : {};
    const amountPaid = Number(
      intentData.baseAmount ?? intentData.grossAmount ?? intentData.expectedAmount ?? 0
    );
    const customerPlatformFee = Number(intentData.customerPlatformFee ?? 0);
    const grossAmount = Number(
      intentData.grossAmount ?? intentData.expectedAmount ?? amountPaid
    );
    const packageId = resolveAuthoritativeRechargePackage(intentData, customerDocId);

    // Webhook records payment in <500ms without calling NXT; if checkout_verify arrives
    // right afterward, still run instant NXT activation cleanly once.
    if (
      payDocId &&
      shouldAttemptNxtFulfillment({
        nxtFulfillmentStatus: payData.nxtFulfillmentStatus,
        source,
        packageId,
      })
    ) {
      const nxtOutcome = await runRechargeAndUpdateQueue({
        paymentDocId: payDocId,
        customerDocId,
        packageId,
        amountPaid,
        adminId,
        orderId: cleanOrderId,
        cfPaymentId: cfPid,
        source,
        packageName: intentData.packageName ? String(intentData.packageName) : undefined,
        stbId: intentData.stbId ? String(intentData.stbId) : undefined,
      });
      return {
        orderId: cleanOrderId,
        status: currentStatus,
        alreadyPaid: true,
        paymentId: cfPid,
        paymentDocId: payDocId,
        amountPaid,
        customerPlatformFee,
        grossAmount,
        newBalance: nxtOutcome.finalBalance,
        customerDocId,
        nxtActivated: nxtOutcome.nxtActivated,
        nxtQueued: nxtOutcome.nxtQueued,
        nxtMessage: nxtOutcome.nxtMessage,
        validity: nxtOutcome.validity,
      };
    }

    const fulfillmentStatus = String(payData.nxtFulfillmentStatus || "").trim().toLowerCase();
    const isQueuedOrProcessing =
      Boolean(packageId) &&
      (fulfillmentStatus === "" ||
        fulfillmentStatus === "processing" ||
        fulfillmentStatus === "retry_requested");

    return {
      orderId: cleanOrderId,
      status: currentStatus,
      alreadyPaid: true,
      paymentId: cfPid,
      paymentDocId: payDocId || undefined,
      amountPaid,
      customerPlatformFee,
      grossAmount,
      newBalance: Number(custSnap.data()?.balanceAmount ?? 0),
      customerDocId,
      nxtActivated: fulfillmentStatus === "completed",
      nxtQueued: isQueuedOrProcessing,
      nxtMessage: payData.nxtFulfillmentMessage ? String(payData.nxtFulfillmentMessage) : undefined,
      validity: payData.nxtValidity ? String(payData.nxtValidity) : undefined,
    };
  }

  const orderData = await getCashfreeMasterOrder(cleanOrderId);
  const cfStatus = String(orderData.order_status || "").trim().toUpperCase();
  const now = AdminTimestamp.now();

  if (cfStatus === "EXPIRED" || cfStatus === "TERMINATED" || cfStatus === "CANCELLED") {
    if (canTransitionOrderStatus(currentStatus, "FAILED")) {
      await intentRef.update({
        status: "FAILED",
        lastPolledAt: now,
        updatedAt: now,
      });
    }
    return {
      orderId: cleanOrderId,
      status: "FAILED",
      alreadyPaid: false,
      customerDocId,
    };
  }

  if (cfStatus !== "PAID") {
    if (canTransitionOrderStatus(currentStatus, "PENDING")) {
      await intentRef.update({
        status: "PENDING",
        lastPolledAt: now,
        updatedAt: now,
      });
    }
    return {
      orderId: cleanOrderId,
      status: "PENDING",
      alreadyPaid: false,
      customerDocId,
    };
  }

  const paymentsList = await getCashfreeMasterOrderPayments(cleanOrderId);
  const successPayment = paymentsList.find(
    (p) => String(p?.payment_status || "").toUpperCase() === "SUCCESS"
  );

  if (!successPayment?.cf_payment_id) {
    await intentRef.update({ lastPolledAt: now, updatedAt: now }).catch(() => {});
    return {
      orderId: cleanOrderId,
      status: "PENDING",
      alreadyPaid: false,
      customerDocId,
    };
  }

  const cfPaymentId = String(successPayment.cf_payment_id);
  const paidAmountInRupees = Number(
    successPayment.payment_amount ?? orderData.order_amount ?? intentData.expectedAmount
  );
  const creditAmountInRupees =
    intentData && Number(intentData.baseAmount) > 0
      ? Number(intentData.baseAmount)
      : paidAmountInRupees;
  const customerPlatformFee = Number(intentData.customerPlatformFee ?? 0);
  const grossAmount = Number(intentData.grossAmount ?? paidAmountInRupees);
  const method = String(successPayment.payment_group || "UPI").toUpperCase();
  const splitBreakdown =
    intentData?.splitMode === "easy_split"
      ? {
          baseAmount: creditAmountInRupees,
          customerPlatformFee,
          grossAmount,
          platformCommission: Number(intentData.platformCommission ?? 0),
          operatorShare: Number(intentData.operatorShare ?? paidAmountInRupees),
          vendorId: String(intentData.vendorId || ""),
        }
      : undefined;

  const recorded = await recordVerifiedGatewayPayment({
    provider: "cashfree",
    paymentId: cfPaymentId,
    orderId: cleanOrderId,
    customerDocId,
    amountInRupees: creditAmountInRupees,
    method,
    source,
    splitBreakdown,
  });

  await adminDb.runTransaction(async (tx) => {
    const freshSnap = await tx.get(intentRef);
    const freshStatus = freshSnap.data()?.status;
    if (canTransitionOrderStatus(freshStatus, "PAID")) {
      tx.update(intentRef, {
        status: "PAID",
        cfPaymentId,
        paidAt: now,
        lastPolledAt: now,
        updatedAt: now,
      });
    }
  });

  const packageId = resolveAuthoritativeRechargePackage(intentData, customerDocId);
  if (packageId) {
    const nxtOutcome = await runRechargeAndUpdateQueue({
      paymentDocId: recorded.paymentDocId,
      customerDocId,
      packageId,
      amountPaid: recorded.amountPaid,
      adminId,
      orderId: cleanOrderId,
      cfPaymentId,
      source,
      packageName: intentData.packageName ? String(intentData.packageName) : undefined,
      stbId: intentData.stbId ? String(intentData.stbId) : undefined,
    });

    return {
      orderId: cleanOrderId,
      status: "PAID",
      alreadyPaid: recorded.alreadyRecorded,
      paymentId: cfPaymentId,
      paymentDocId: recorded.paymentDocId,
      amountPaid: recorded.amountPaid,
      customerPlatformFee,
      grossAmount,
      newBalance: nxtOutcome.finalBalance,
      customerDocId,
      nxtActivated: nxtOutcome.nxtActivated,
      nxtQueued: nxtOutcome.nxtQueued,
      nxtMessage: nxtOutcome.nxtMessage,
      validity: nxtOutcome.validity,
    };
  }

  return {
    orderId: cleanOrderId,
    status: "PAID",
    alreadyPaid: recorded.alreadyRecorded,
    paymentId: cfPaymentId,
    paymentDocId: recorded.paymentDocId,
    amountPaid: recorded.amountPaid,
    customerPlatformFee,
    grossAmount,
    newBalance: recorded.newBalance,
    customerDocId,
  };
}
