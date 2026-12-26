import { NextRequest, NextResponse } from "next/server";
import {
  extractCustomerToken,
  isHighEntropyDocId,
  verifyCustomerToken,
} from "@/lib/crypto/customer-token";
import { createCashfreeSplitOrder } from "@/lib/cashfree/easy-split-client";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { evaluateNxtRenewalEligibility } from "@/lib/nxt/renewal-eligibility";
import {
  computeCustomerPlatformFee,
  resolveOperatorCommissionSplit,
} from "@/lib/payments/commission-engine";
import { computeSelfRechargeQuote } from "@/lib/payments/self-recharge";
import {
  PAYMENT_LIMITS,
  PaymentProviderName,
  PaymentValidationError,
} from "@/lib/payments/types";
import { logSystemEvent } from "@/lib/system-logger";

export interface CreateOrderHandlerOptions {
  requireEasySplit?: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function validateBillRupees(rawAmount: unknown): number {
  const num = Number(rawAmount);
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    throw new PaymentValidationError("Enter a valid bill amount.", 400);
  }
  const rounded = round2(num);
  if (rounded < PAYMENT_LIMITS.MIN_RUPEES || rounded > PAYMENT_LIMITS.MAX_RUPEES) {
    throw new PaymentValidationError(
      `Amount must be between ₹${PAYMENT_LIMITS.MIN_RUPEES} and ₹${PAYMENT_LIMITS.MAX_RUPEES}.`,
      400
    );
  }
  return rounded;
}

/**
 * Shared order creation handler used by `/api/create-bill-order`, `/api/payments/create-order`,
 * and legacy `/api/razorpay/create-order`. Resolves active Easy Split vendor + Super-Admin
 * commission rules dynamically and never trusts split/commission values from the client.
 */
export async function handleCreateOrderRequest(
  req: NextRequest,
  _forcedProvider?: PaymentProviderName,
  logSource = "/api/payments/create-order",
  _options: CreateOrderHandlerOptions = {}
): Promise<NextResponse> {
  try {
    const body = await req.json();
    const customerDocId = String(body?.customerDocId || body?.customerId || "").trim();
    const mode = body?.mode === "recharge" ? "recharge" : "due_only";
    const packageId = String(body?.packageId || "").trim();

    if (!customerDocId || customerDocId.length > 128) {
      return NextResponse.json({ error: "Valid Customer ID is required." }, { status: 400 });
    }

    const rawToken = extractCustomerToken(req, body?.actionToken);
    const verifiedToken = verifyCustomerToken(rawToken, customerDocId, ["portal", "action"]);
    if (!verifiedToken && !isHighEntropyDocId(customerDocId)) {
      return NextResponse.json(
        { error: "Customer session required. Please reopen your bill link or verify your mobile." },
        { status: 401 }
      );
    }

    const adminDb = getAdminDb();
    const custSnap = await adminDb.collection("customers").doc(customerDocId).get();
    if (!custSnap.exists) {
      return NextResponse.json({ error: "Customer account not found." }, { status: 404 });
    }

    const custData = custSnap.data() || {};
    const adminId = String(custData.adminId || custData.userId || "").trim();
    if (!adminId) {
      return NextResponse.json({ error: "Customer is not linked to an operator." }, { status: 400 });
    }

    const tenantSnap = await adminDb.collection("tenants").doc(adminId).get();
    const tenantData = tenantSnap.exists ? tenantSnap.data() || {} : {};
    const cashfreeVendorId = String(tenantData.cashfreeVendorId || "").trim();
    const vendorKycStatus = String(tenantData.vendorKycStatus || "").trim().toUpperCase();
    const onlineCollectionEnabled = tenantData.onlineCollectionEnabled !== false;

    // Platform policy: ALL customer bill/recharge payments require verified Easy Split onboarding (no exceptions).
    if (!cashfreeVendorId) {
      return NextResponse.json(
        { error: "Operator payout account has not been onboarded yet." },
        { status: 400 }
      );
    }
    if (vendorKycStatus !== "ACTIVE") {
      return NextResponse.json(
        {
          error: `Operator payout KYC is "${vendorKycStatus || "PENDING"}". Online collections will enable once verified.`,
        },
        { status: 403 }
      );
    }
    if (!onlineCollectionEnabled) {
      return NextResponse.json(
        { error: "Online collections are temporarily paused for this operator." },
        { status: 403 }
      );
    }

    let amountInRupees: number;
    let returnPath: string | undefined;
    let packageName = "";
    const stbId = String(custData.stbId || "").trim();

    if (mode === "recharge") {
      if (!packageId) {
        return NextResponse.json({ error: "Package selection is required for recharge." }, { status: 400 });
      }
      const pkgSnap = await adminDb.collection("packages").doc(packageId).get();
      if (!pkgSnap.exists) {
        return NextResponse.json({ error: "Selected package not found." }, { status: 404 });
      }
      const pkgData = pkgSnap.data() || {};
      const pkgOperator = String(pkgData.operatorUid || pkgData.adminId || "");
      if (pkgOperator !== adminId) {
        return NextResponse.json({ error: "Package does not belong to this operator." }, { status: 403 });
      }
      const nxtPlans = Array.isArray(pkgData.nxtPlans) ? pkgData.nxtPlans : [];
      if (nxtPlans.length === 0 || !String(custData.stbId || "").trim()) {
        return NextResponse.json(
          { error: "Self-recharge is not available for this box/package." },
          { status: 400 }
        );
      }

      const renewalEligibility = evaluateNxtRenewalEligibility({
        customerType: custData.customerType,
        stbId: custData.stbId,
        lastRechargeDate: custData.lastRechargeDate,
        expiryDate: custData.expiryDate,
      });
      if (!renewalEligibility.allowed) {
        return NextResponse.json(
          {
            error: `Your TV connection is active. Renewal opens in ${renewalEligibility.daysRemaining} day(s) (15 days after last recharge).`,
          },
          { status: 400 }
        );
      }

      const currentPkgName = String(custData.packageName || custData.plan || "").trim();
      const incomingPkgName = String(pkgData.packageName ?? pkgData.name ?? "").trim();
      if (
        renewalEligibility.action === "RENEWAL" &&
        currentPkgName &&
        incomingPkgName &&
        currentPkgName.toLowerCase() !== incomingPkgName.toLowerCase()
      ) {
        return NextResponse.json(
          {
            error: `Active boxes can only renew their current pack (${currentPkgName}).`,
          },
          { status: 400 }
        );
      }

      const pkgPrice = Number(pkgData.packageAmount ?? pkgData.price ?? 0);
      packageName = String(pkgData.packageName ?? pkgData.name ?? "").trim();
      const quote = computeSelfRechargeQuote(Number(custData.balanceAmount ?? 0), pkgPrice);
      if (quote.payableAmount < 1) {
        return NextResponse.json(
          { error: "Your advance balance already covers this recharge. Please contact helpline." },
          { status: 400 }
        );
      }
      amountInRupees = quote.payableAmount;
      returnPath = `/pay?id=${encodeURIComponent(customerDocId)}&mode=recharge&pkg=${encodeURIComponent(packageId)}`;
    } else {
      const dueBalance = Number(custData.balanceAmount ?? 0);
      const requestedRaw =
        body?.amount !== undefined && body?.amount !== null && body?.amount !== ""
          ? body.amount
          : dueBalance;
      amountInRupees = validateBillRupees(requestedRaw);
    }

    const origin =
      req.headers.get("origin") ||
      (req.headers.get("host") ? `https://${req.headers.get("host")}` : "https://cablekhata.navanidhi.org");

    const feeCalc = computeCustomerPlatformFee(
      amountInRupees,
      tenantData.customerPlatformFee
    );
    const split = await resolveOperatorCommissionSplit(adminId, feeCalc.grossAmount);
    const safeDocId = customerDocId.replace(/[^a-zA-Z0-9_-]/g, "");
    const orderId = `cf_es_${safeDocId.slice(0, 12)}_${Date.now()}`.slice(0, 48);
    const defaultPath = `/pay?id=${encodeURIComponent(customerDocId)}&order_id=${encodeURIComponent(orderId)}`;
    const customPath = returnPath
      ? `${returnPath}&order_id=${encodeURIComponent(orderId)}`
      : defaultPath;

    const splitOrder = await createCashfreeSplitOrder({
      orderId,
      amountInRupees: split.grossAmount,
      customerId: safeDocId,
      customerName: String(custData.name || "Customer"),
      customerPhone: String(custData.mobile || ""),
      customerDocId,
      customerCode: String(custData.customerId || customerDocId),
      returnUrl: `${origin}${customPath}`,
      vendorId: cashfreeVendorId,
      operatorShare: split.operatorShare,
    });

    const now = AdminTimestamp.now();
    await adminDb.collection("payment_intents").doc(splitOrder.orderId).set({
      customerDocId,
      packageId: mode === "recharge" ? packageId : "",
      packageName,
      stbId,
      mode,
      baseAmount: feeCalc.baseAmount,
      customerPlatformFee: feeCalc.feeAmount,
      customerPlatformFeeSnapshot: {
        feeType: feeCalc.feeType,
        feeValue: feeCalc.feeValue,
      },
      expectedAmount: split.grossAmount,
      grossAmount: split.grossAmount,
      platformCommission: split.commissionAmount,
      operatorShare: split.operatorShare,
      vendorId: cashfreeVendorId,
      commissionSnapshot: {
        source: split.source,
        feeType: split.feeType,
        feeValue: split.feeValue,
        passPgFeesToVendor: split.passPgFeesToVendor,
      },
      splitMode: "easy_split",
      status: "CREATED",
      adminId,
      createdAt: now,
      updatedAt: now,
    });

    return NextResponse.json({
      order_id: splitOrder.orderId,
      payment_session_id: splitOrder.paymentSessionId,
      provider: "cashfree",
      orderId: splitOrder.orderId,
      paymentSessionId: splitOrder.paymentSessionId,
      amount: Math.round(split.grossAmount * 100),
      baseAmount: feeCalc.baseAmount,
      customerPlatformFee: feeCalc.feeAmount,
      amountInRupees: split.grossAmount,
      currency: "INR",
      environment: splitOrder.environment,
    });
  } catch (err: any) {
    await logSystemEvent({
      level: err instanceof PaymentValidationError && err.statusCode < 500 ? "warn" : "error",
      category: "payment",
      source: logSource,
      message: err?.message || "Order creation failed.",
    });
    if (err instanceof PaymentValidationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error(`${logSource} error:`, err);
    return NextResponse.json(
      { error: err?.message || "Internal server error." },
      { status: 500 }
    );
  }
}
