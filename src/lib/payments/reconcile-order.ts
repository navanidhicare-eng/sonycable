import {
  getCashfreeMasterOrder,
  getCashfreeMasterOrderPayments,
} from "@/lib/cashfree/easy-split-client";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { resolveAuthoritativeRechargePackage } from "@/lib/payments/intent-validator";
import { recordVerifiedGatewayPayment } from "@/lib/payments/ledger-recorder";
import { canTransitionOrderStatus, OrderIntentStatus } from "@/lib/payments/order-state";
import { executeSelfRechargeFulfillment } from "@/lib/payments/self-recharge";
import { PaymentValidationError } from "@/lib/payments/types";
import { logSystemEvent } from "@/lib/system-logger";

export interface ReconcileOrderOutcome {
  orderId: string;
  status: OrderIntentStatus;
  alreadyPaid: boolean;
  paymentId?: string;
  paymentDocId?: string;
  amountPaid?: number;
  newBalance?: number;
  customerDocId: string;
  nxtActivated?: boolean;
  nxtMessage?: string;
  validity?: string;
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
    return {
      orderId: cleanOrderId,
      status: currentStatus,
      alreadyPaid: true,
      paymentId: cfPid,
      paymentDocId: payDocId || undefined,
      amountPaid: Number(intentData.grossAmount ?? intentData.expectedAmount ?? 0),
      newBalance: Number(custSnap.data()?.balanceAmount ?? 0),
      customerDocId,
      nxtActivated: payData.nxtFulfillmentStatus === "completed",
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
  const amountInRupees = Number(successPayment.payment_amount ?? orderData.order_amount ?? intentData.expectedAmount);
  const method = String(successPayment.payment_group || "UPI").toUpperCase();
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
    orderId: cleanOrderId,
    customerDocId,
    amountInRupees,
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
    const nxtOutcome = await executeSelfRechargeFulfillment({
      paymentDocId: recorded.paymentDocId,
      customerDocId,
      packageId,
      amountPaid: recorded.amountPaid,
    });

    if (!nxtOutcome.nxtActivated) {
      await logSystemEvent({
        level: "critical",
        category: "nxt",
        source: `/api/payments/${source}`,
        message: `Split payment ₹${recorded.amountPaid} captured but NXT activation pending: ${nxtOutcome.nxtMessage}`,
        adminId,
        customerId: customerDocId,
        orderId: cleanOrderId,
        paymentId: cfPaymentId,
        metadata: { packageId, splitMode: "easy_split" },
      });
    }

    return {
      orderId: cleanOrderId,
      status: "PAID",
      alreadyPaid: recorded.alreadyRecorded,
      paymentId: cfPaymentId,
      paymentDocId: recorded.paymentDocId,
      amountPaid: recorded.amountPaid,
      newBalance: nxtOutcome.finalBalance,
      customerDocId,
      nxtActivated: nxtOutcome.nxtActivated,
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
    newBalance: recorded.newBalance,
    customerDocId,
  };
}
