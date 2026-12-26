import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { decryptNxtCredentials } from "@/lib/crypto/nxt-cipher";
import { evaluateNxtRenewalEligibility } from "@/lib/nxt/renewal-eligibility";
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
  cachedCookie?: string;
  managedByQueue?: boolean;
}

export interface ExecuteSelfRechargeOutcome {
  nxtActivated: boolean;
  nxtMessage: string;
  validity?: string;
  finalBalance: number;
  alreadyFulfilled?: boolean;
  skippedDueRemaining?: boolean;
  sessionCookie?: string;
  errorDetail?: string;
}

/**
 * Runs after `recordVerifiedGatewayPayment` has credited `amountPaid` to `customer.balanceAmount`.
 * Idempotently verifies the ₹0 balance rule and triggers NXT Portal recharge on the server.
 */
export async function executeSelfRechargeFulfillment(
  params: ExecuteSelfRechargeParams
): Promise<ExecuteSelfRechargeOutcome> {
  const { paymentDocId, customerDocId, packageId, amountPaid } = params;
  const adminDb = getAdminDb();
  const paymentRef = adminDb.collection("payments").doc(paymentDocId);
  const customerRef = adminDb.collection("customers").doc(customerDocId);

  // 1. Acquire idempotency lock on the payment doc so concurrent webhook/verify never double-recharges NXT
  const lockResult = await adminDb.runTransaction(async (tx) => {
    const paySnap = await tx.get(paymentRef);
    if (!paySnap.exists) {
      throw new PaymentValidationError("Payment record not found for fulfillment.", 404);
    }
    const payData = paySnap.data() || {};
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
    const custSnap = await customerRef.get();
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
      customerRef.get(),
      adminDb.collection("packages").doc(packageId).get(),
    ]);

    if (!custSnap.exists || !pkgSnap.exists) {
      throw new Error("Customer or package not found.");
    }

    const custData = custSnap.data() || {};
    const pkgData = pkgSnap.data() || {};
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
      await paymentRef.update({
        nxtFulfillmentStatus: "skipped_due_remaining",
        nxtFulfillmentMessage: msg,
      });
      return {
        nxtActivated: false,
        skippedDueRemaining: true,
        nxtMessage: msg,
        finalBalance: balanceAfterPayment,
      };
    }

    if (!stbId || planIds.length === 0) {
      const msg = "Payment credited. Contact operator to activate box (STB or NXT pack not linked).";
      await paymentRef.update({
        nxtFulfillmentStatus: "failed",
        nxtFulfillmentMessage: msg,
      });
      return {
        nxtActivated: false,
        nxtMessage: msg,
        errorDetail: "Missing STB number or linked NXT packs.",
        finalBalance: balanceAfterPayment,
      };
    }

    // Load operator's encrypted NXT credentials
    const nxtCfgSnap = await adminDb.collection("tenant_nxt_configs").doc(adminId).get();
    const nxtCfgData = nxtCfgSnap.data();
    if (!nxtCfgSnap.exists || !nxtCfgData?.encryptedCreds) {
      const msg = "Payment credited. Operator NXT auto-recharge is not configured yet.";
      if (!params.managedByQueue) {
        await adminDb.collection("pending_nxt_activations").doc(paymentDocId).set({
          adminId,
          customerId: customerDocId,
          customerName: custData.name || "Customer",
          stbId,
          packageId,
          packageName,
          amountPaid,
          reason: msg,
          status: "manual_action_needed",
          retryCount: 0,
          createdAt: AdminTimestamp.now(),
        });
      }
      await paymentRef.update({
        nxtFulfillmentStatus: "failed",
        nxtFulfillmentMessage: msg,
      });
      return {
        nxtActivated: false,
        nxtMessage: msg,
        errorDetail: "Operator NXT not configured.",
        finalBalance: balanceAfterPayment,
      };
    }

    const creds = decryptNxtCredentials(String(nxtCfgData.encryptedCreds));
    const cachedCan = custData.nxtCan ? String(custData.nxtCan).trim() : undefined;
    const renewalEligibility = evaluateNxtRenewalEligibility({
      customerType: custData.customerType,
      stbId,
      lastRechargeDate: custData.lastRechargeDate,
      expiryDate: custData.expiryDate,
    });
    const nxtRes = await nxtServerRechargeStb({
      username: creds.username,
      password: creds.password,
      stbOrVcNumber: stbId,
      planIds,
      activationType: renewalEligibility.nxtType,
      cachedCookie: params.cachedCookie,
      cachedCan,
    });

    // Write nxt_logs ONLY on failures or partial activations (clean successes already live in `recharges`)
    if (!nxtRes.isSuccess) {
      await adminDb
        .collection("nxt_logs")
        .add({
          adminId,
          operatorUid: "customer_self_pay",
          customerId: customerDocId,
          customerName: custData.name || "Customer",
          stbId,
          packageId,
          packageName,
          planIds,
          amount: packagePrice,
          status: nxtRes.activationIds.length > 0 ? "partial_success" : "failed",
          isSuccess: false,
          hasPartialSuccess: nxtRes.activationIds.length > 0,
          activationIds: nxtRes.activationIds,
          errorMessage: nxtRes.error || "",
          message: nxtRes.message,
          validity: nxtRes.validity || null,
          customerCan: nxtRes.customerCan || null,
          gatewayPaymentDocId: paymentDocId,
          createdAt: AdminTimestamp.now(),
          expiresAt: AdminTimestamp.fromDate(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)),
        })
        .catch(() => {});

      if (!params.managedByQueue) {
        await adminDb.collection("pending_nxt_activations").doc(paymentDocId).set({
          adminId,
          customerId: customerDocId,
          customerName: custData.name || "Customer",
          stbId,
          packageId,
          packageName,
          amountPaid,
          reason: nxtRes.message,
          status: "pending",
          createdAt: AdminTimestamp.now(),
        });
      }
      await paymentRef.update({
        nxtFulfillmentStatus: "failed",
        nxtFulfillmentMessage: nxtRes.message,
      });
      return {
        nxtActivated: false,
        nxtMessage: `Payment ₹${amountPaid} saved safely! NXT activation pending: ${nxtRes.message}`,
        finalBalance: balanceAfterPayment,
        sessionCookie: nxtRes.sessionCookie,
        errorDetail: nxtRes.error || nxtRes.message,
      };
    }

    // NXT succeeded -> atomically bill packagePrice, update expiryDate, cache nxtCan, record recharge, mark payment completed
    const now = new Date();
    let newExpiry = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    if (nxtRes.validity) {
      const parsed = new Date(`${nxtRes.validity}T23:59:59`);
      if (!isNaN(parsed.getTime())) newExpiry = parsed;
    }

    const newRechargeRef = adminDb.collection("recharges").doc();
    let computedFinalBalance = finalBalanceIfBilled;

    await adminDb.runTransaction(async (tx) => {
      const freshCustSnap = await tx.get(customerRef);
      const freshBalance = Number(freshCustSnap.data()?.balanceAmount ?? balanceAfterPayment);
      computedFinalBalance = Math.round((freshBalance + packagePrice) * 100) / 100;

      const custUpdates: Record<string, any> = {
        balanceAmount: computedFinalBalance,
        expiryDate: AdminTimestamp.fromDate(newExpiry),
        lastRechargeDate: AdminTimestamp.now(),
        packageName,
        updatedAt: AdminTimestamp.now(),
      };
      if (nxtRes.customerCan) {
        custUpdates.nxtCan = nxtRes.customerCan;
      }

      tx.update(customerRef, custUpdates);

      tx.set(newRechargeRef, {
        customerId: customerDocId,
        customerName: custData.name || "Customer",
        packageId,
        packageName,
        amount: packagePrice,
        msoCost,
        profitMargin: Math.round((packagePrice - msoCost) * 100) / 100,
        months: 1,
        rechargeDate: AdminTimestamp.now(),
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

      tx.update(paymentRef, {
        nxtFulfillmentStatus: "completed",
        nxtFulfillmentMessage: nxtRes.message,
        nxtValidity: nxtRes.validity || null,
        nxtActivationIds: nxtRes.activationIds,
      });
    });

    return {
      nxtActivated: true,
      nxtMessage: nxtRes.message,
      validity: nxtRes.validity,
      finalBalance: computedFinalBalance,
      sessionCookie: nxtRes.sessionCookie,
    };
  } catch (err: any) {
    await paymentRef
      .update({
        nxtFulfillmentStatus: "failed",
        nxtFulfillmentMessage: err?.message || "Fulfillment error",
      })
      .catch(() => {});
    throw err;
  }
}
