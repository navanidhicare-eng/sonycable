import { db } from "@/lib/firebase";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  runTransaction,
  setDoc,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import { decryptNxtCredentials } from "@/lib/crypto/nxt-cipher";
import { nxtServerRechargeStb } from "@/lib/nxt/server-client";
import { PaymentValidationError } from "./types";

export interface SelfRechargeQuote {
  pendingDue: number;
  advanceCredit: number;
  packagePrice: number;
  payableAmount: number;
  expectedFinalBalance: number;
}

/**
 * Computes exact payable amount enforcing the `₹0` Balance Rule:
 * Customer must clear all pending due + cover the selected package price
 * (minus any existing advance credit) so finalBalance <= 0.
 */
export function computeSelfRechargeQuote(
  currentBalance: number,
  packagePrice: number
): SelfRechargeQuote {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const bal = Number.isFinite(currentBalance) ? currentBalance : 0;
  const price = Number.isFinite(packagePrice) && packagePrice > 0 ? packagePrice : 0;

  const pendingDue = round2(Math.max(0, bal));
  const advanceCredit = round2(Math.max(0, -bal));
  const payableAmount = round2(Math.max(0, pendingDue + price - advanceCredit));
  const expectedFinalBalance = round2(bal + price - payableAmount);

  return {
    pendingDue,
    advanceCredit,
    packagePrice: round2(price),
    payableAmount,
    expectedFinalBalance,
  };
}

export interface ExecuteSelfRechargeParams {
  paymentDocId: string;
  customerDocId: string;
  packageId: string;
  amountPaid: number;
}

export interface ExecuteSelfRechargeOutcome {
  nxtActivated: boolean;
  nxtMessage: string;
  validity?: string;
  finalBalance: number;
  alreadyFulfilled?: boolean;
}

/**
 * Runs after `recordVerifiedGatewayPayment` has credited `amountPaid` to `customer.balanceAmount`.
 * Idempotently verifies the ₹0 balance rule and triggers NXT Portal recharge on the server.
 */
export async function executeSelfRechargeFulfillment(
  params: ExecuteSelfRechargeParams
): Promise<ExecuteSelfRechargeOutcome> {
  const { paymentDocId, customerDocId, packageId, amountPaid } = params;
  const paymentRef = doc(db, "payments", paymentDocId);
  const customerRef = doc(db, "customers", customerDocId);

  // 1. Acquire idempotency lock on the payment doc so concurrent webhook/verify never double-recharges NXT
  const lockResult = await runTransaction(db, async (tx) => {
    const paySnap = await tx.get(paymentRef);
    if (!paySnap.exists()) {
      throw new PaymentValidationError("Payment record not found for fulfillment.", 404);
    }
    const payData = paySnap.data();
    if (
      payData.nxtFulfillmentStatus === "completed" ||
      payData.nxtFulfillmentStatus === "processing"
    ) {
      return {
        skip: true as const,
        status: String(payData.nxtFulfillmentStatus),
        message: String(payData.nxtFulfillmentMessage || "Already processed."),
        validity: payData.nxtValidity as string | undefined,
      };
    }
    tx.update(paymentRef, {
      nxtFulfillmentStatus: "processing",
      nxtPackageId: packageId,
    });
    return { skip: false as const };
  });

  if (lockResult.skip) {
    const custSnap = await getDoc(customerRef);
    return {
      nxtActivated: lockResult.status === "completed",
      nxtMessage: lockResult.message,
      validity: lockResult.validity,
      finalBalance: Number(custSnap.data()?.balanceAmount ?? 0),
      alreadyFulfilled: true,
    };
  }

  try {
    const [custSnap, pkgSnap] = await Promise.all([
      getDoc(customerRef),
      getDoc(doc(db, "packages", packageId)),
    ]);

    if (!custSnap.exists() || !pkgSnap.exists()) {
      throw new Error("Customer or package not found.");
    }

    const custData = custSnap.data();
    const pkgData = pkgSnap.data();
    const adminId = String(custData.adminId || custData.userId || "");
    const pkgOperator = String(pkgData.operatorUid || pkgData.adminId || "");

    if (!adminId || pkgOperator !== adminId) {
      throw new Error("Cross-tenant package mismatch.");
    }

    const packagePrice = Number(pkgData.packageAmount ?? pkgData.price ?? 0);
    const msoCost = Number(pkgData.msoAmount ?? pkgData.msoCost ?? 0);
    const packageName = String(pkgData.packageName ?? pkgData.name ?? "Cable Package");
    const rawNxtPlans = Array.isArray(pkgData.nxtPlans) ? pkgData.nxtPlans : [];
    const planIds = rawNxtPlans
      .map((p: any) => String(p?.planid || "").trim())
      .filter(Boolean);

    const stbId = String(custData.stbId || "").trim();
    const balanceAfterPayment = Number(custData.balanceAmount ?? 0);
    const finalBalanceIfBilled = Math.round((balanceAfterPayment + packagePrice) * 100) / 100;

    // Enforce ₹0 Balance Rule before activating TV box
    if (finalBalanceIfBilled > 0.01) {
      const msg = `Payment of ₹${amountPaid} credited to your due. Clear remaining ₹${finalBalanceIfBilled} to activate TV.`;
      await updateDoc(paymentRef, {
        nxtFulfillmentStatus: "skipped_due_remaining",
        nxtFulfillmentMessage: msg,
      });
      return {
        nxtActivated: false,
        nxtMessage: msg,
        finalBalance: balanceAfterPayment,
      };
    }

    if (!stbId || planIds.length === 0) {
      const msg = "Payment credited. Contact operator to activate box (STB or NXT pack not linked).";
      await updateDoc(paymentRef, {
        nxtFulfillmentStatus: "failed",
        nxtFulfillmentMessage: msg,
      });
      return {
        nxtActivated: false,
        nxtMessage: msg,
        finalBalance: balanceAfterPayment,
      };
    }

    // Load operator's encrypted NXT credentials
    const nxtCfgSnap = await getDoc(doc(db, "tenant_nxt_configs", adminId));
    if (!nxtCfgSnap.exists() || !nxtCfgSnap.data()?.encryptedCreds) {
      const msg = "Payment credited. Operator NXT auto-recharge is not configured yet.";
      await setDoc(doc(db, "pending_nxt_activations", paymentDocId), {
        adminId,
        customerId: customerDocId,
        customerName: custData.name || "Customer",
        stbId,
        packageId,
        packageName,
        amountPaid,
        reason: msg,
        status: "pending",
        createdAt: Timestamp.now(),
      });
      await updateDoc(paymentRef, {
        nxtFulfillmentStatus: "failed",
        nxtFulfillmentMessage: msg,
      });
      return {
        nxtActivated: false,
        nxtMessage: msg,
        finalBalance: balanceAfterPayment,
      };
    }

    const creds = decryptNxtCredentials(String(nxtCfgSnap.data().encryptedCreds));
    const nxtRes = await nxtServerRechargeStb({
      username: creds.username,
      password: creds.password,
      stbOrVcNumber: stbId,
      planIds,
    });

    if (!nxtRes.isSuccess) {
      await setDoc(doc(db, "pending_nxt_activations", paymentDocId), {
        adminId,
        customerId: customerDocId,
        customerName: custData.name || "Customer",
        stbId,
        packageId,
        packageName,
        amountPaid,
        reason: nxtRes.message,
        status: "pending",
        createdAt: Timestamp.now(),
      });
      await updateDoc(paymentRef, {
        nxtFulfillmentStatus: "failed",
        nxtFulfillmentMessage: nxtRes.message,
      });
      return {
        nxtActivated: false,
        nxtMessage: `Payment ₹${amountPaid} saved safely! NXT activation pending: ${nxtRes.message}`,
        finalBalance: balanceAfterPayment,
      };
    }

    // NXT succeeded -> bill packagePrice, update expiryDate to NXT validity, record recharge
    const now = new Date();
    let newExpiry = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    if (nxtRes.validity) {
      const parsed = new Date(`${nxtRes.validity}T23:59:59`);
      if (!isNaN(parsed.getTime())) newExpiry = parsed;
    }

    await updateDoc(customerRef, {
      balanceAmount: finalBalanceIfBilled,
      expiryDate: Timestamp.fromDate(newExpiry),
      lastRechargeDate: Timestamp.now(),
      packageName,
      updatedAt: Timestamp.now(),
    });

    await addDoc(collection(db, "recharges"), {
      customerId: customerDocId,
      customerName: custData.name || "Customer",
      packageId,
      packageName,
      amount: packagePrice,
      msoCost,
      profitMargin: Math.round((packagePrice - msoCost) * 100) / 100,
      months: 1,
      rechargeDate: Timestamp.now(),
      rechargedBy: "customer_self_pay",
      rechargedByName: "Customer Self-Pay",
      adminId,
      type: "Recharge",
      paymentReceived: true,
      nxtSynced: true,
      nxtCan: nxtRes.customerCan || null,
      nxtActivationIds: nxtRes.activationIds,
      gatewayPaymentDocId: paymentDocId,
    });

    await updateDoc(paymentRef, {
      nxtFulfillmentStatus: "completed",
      nxtFulfillmentMessage: nxtRes.message,
      nxtValidity: nxtRes.validity || null,
      nxtActivationIds: nxtRes.activationIds,
    });

    return {
      nxtActivated: true,
      nxtMessage: nxtRes.message,
      validity: nxtRes.validity,
      finalBalance: finalBalanceIfBilled,
    };
  } catch (err: any) {
    await updateDoc(paymentRef, {
      nxtFulfillmentStatus: "failed",
      nxtFulfillmentMessage: err?.message || "Fulfillment error",
    }).catch(() => {});
    throw err;
  }
}
