import crypto from "crypto";
import Razorpay from "razorpay";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";

export function getRazorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";
  if (!keyId || !keySecret) {
    throw new Error("Razorpay API credentials are not configured on the server.");
  }
  return { keyId, keySecret };
}

export function getRazorpayClient() {
  const { keyId, keySecret } = getRazorpayCredentials();
  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
}

export function verifyHmacSignature(payload: string, signature: string, secret: string): boolean {
  if (!payload || !signature || !secret) return false;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(signature, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export interface RecordPaymentParams {
  paymentId: string;
  orderId: string;
  customerDocId: string;
  amountInRupees: number;
  method: string;
  source: "checkout_verify" | "webhook";
}

export interface RecordPaymentResult {
  alreadyRecorded: boolean;
  newBalance: number;
  previousBalance: number;
  amountPaid: number;
  customerName: string;
}

/**
 * Atomically and idempotently records a verified Razorpay payment in Firestore via Admin SDK.
 * Uses deterministic payment doc ID `rzp_<paymentId>` inside a Firestore transaction
 * so concurrent `/verify` and `/webhook` calls can never deduct balance twice.
 */
export async function recordVerifiedRazorpayPayment(
  params: RecordPaymentParams
): Promise<RecordPaymentResult> {
  const { paymentId, orderId, customerDocId, amountInRupees, method, source } = params;

  if (!paymentId || !customerDocId || amountInRupees <= 0) {
    throw new Error("Invalid payment parameters for recording.");
  }

  const adminDb = getAdminDb();
  const paymentRef = adminDb.collection("payments").doc(`rzp_${paymentId}`);
  const customerRef = adminDb.collection("customers").doc(customerDocId);

  return await adminDb.runTransaction(async (tx) => {
    const existingPayment = await tx.get(paymentRef);
    const customerSnap = await tx.get(customerRef);

    if (!customerSnap.exists) {
      throw new Error(`Customer document ${customerDocId} not found.`);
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
      method: `Razorpay (${method || "UPI"})`,
      collectedBy: "online_razorpay",
      collectionDate: AdminTimestamp.now(),
      adminId: custData.adminId || custData.userId || "",
      razorpayPaymentId: paymentId,
      razorpayOrderId: orderId,
      verifiedVia: source,
    });

    return {
      alreadyRecorded: false,
      newBalance,
      previousBalance: currentBalance,
      amountPaid: amountInRupees,
      customerName,
    };
  });
}
