import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { PaymentProviderName, PaymentValidationError } from "./types";

export interface RecordGatewayPaymentParams {
  provider: PaymentProviderName;
  paymentId: string;
  orderId: string;
  customerDocId: string;
  amountInRupees: number;
  method: string;
  source: "checkout_verify" | "webhook";
  splitBreakdown?: {
    baseAmount?: number;
    customerPlatformFee?: number;
    grossAmount: number;
    platformCommission: number;
    operatorShare: number;
    vendorId?: string;
  };
}

export interface RecordGatewayPaymentResult {
  alreadyRecorded: boolean;
  newBalance: number;
  previousBalance: number;
  amountPaid: number;
  customerName: string;
  paymentDocId: string;
}

/**
 * Atomically and idempotently records a verified payment in Firestore via Admin SDK.
 * Uses deterministic doc ID `<prefix>_<paymentId>` so concurrent checkout verify
 * and async webhook calls can never deduct a customer's balance twice.
 */
export async function recordVerifiedGatewayPayment(
  params: RecordGatewayPaymentParams
): Promise<RecordGatewayPaymentResult> {
  const { provider, paymentId, orderId, customerDocId, amountInRupees, method, source, splitBreakdown } = params;

  if (!paymentId || !customerDocId || !Number.isFinite(amountInRupees) || amountInRupees <= 0) {
    throw new PaymentValidationError("Invalid payment parameters for ledger recording.", 400);
  }

  const adminDb = getAdminDb();
  const prefix = provider === "cashfree" ? "cf" : "rzp";
  const safePaymentId = paymentId.replace(/[^a-zA-Z0-9_-]/g, "");
  const paymentDocId = `${prefix}_${safePaymentId}`;
  const paymentRef = adminDb.collection("payments").doc(paymentDocId);
  const customerRef = adminDb.collection("customers").doc(customerDocId);

  const providerLabel = provider === "cashfree" ? "Cashfree" : "Razorpay";

  return await adminDb.runTransaction(async (tx) => {
    const existingPayment = await tx.get(paymentRef);
    const customerSnap = await tx.get(customerRef);

    if (!customerSnap.exists) {
      throw new PaymentValidationError(`Customer document ${customerDocId} not found.`, 404);
    }

    const custData = customerSnap.data() || {};
    const currentBalance = Number(custData.balanceAmount ?? 0);
    const customerName = (custData.name || "Customer").toString();

    if (existingPayment.exists) {
      const prevData = existingPayment.data() || {};
      return {
        alreadyRecorded: true,
        newBalance: currentBalance,
        previousBalance: Number(prevData.previousBalance ?? currentBalance),
        amountPaid: Number(prevData.amount ?? amountInRupees),
        customerName,
        paymentDocId,
      };
    }

    const newBalance = Math.round((currentBalance - amountInRupees) * 100) / 100;

    tx.update(customerRef, {
      balanceAmount: newBalance,
      updatedAt: AdminTimestamp.now(),
    });

    tx.set(paymentRef, {
      customerId: customerDocId,
      customerName,
      amount: amountInRupees,
      previousBalance: currentBalance,
      newBalance,
      method: `${providerLabel} (${method || "UPI"})`,
      collectedBy: `online_${provider}`,
      collectionDate: AdminTimestamp.now(),
      adminId: custData.adminId || custData.userId || "",
      gatewayProvider: provider,
      gatewayPaymentId: paymentId,
      gatewayOrderId: orderId,
      verifiedVia: source,
      ...(splitBreakdown
        ? {
            splitMode: "easy_split",
            baseAmount: splitBreakdown.baseAmount ?? amountInRupees,
            customerPlatformFee: splitBreakdown.customerPlatformFee ?? 0,
            grossAmount: splitBreakdown.grossAmount,
            platformCommission: splitBreakdown.platformCommission,
            operatorShare: splitBreakdown.operatorShare,
            vendorId: splitBreakdown.vendorId || "",
          }
        : {}),
    });

    return {
      alreadyRecorded: false,
      newBalance,
      previousBalance: currentBalance,
      amountPaid: amountInRupees,
      customerName,
      paymentDocId,
    };
  });
}
