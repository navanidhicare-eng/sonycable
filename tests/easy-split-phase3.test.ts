import test from "node:test";
import assert from "node:assert/strict";
import {
  createCashfreeSplitOrder,
  ensureCashfreeReturnUrl,
} from "../src/lib/cashfree/easy-split-client";
import {
  calculateCommissionSplit,
  selectActiveCommissionRule,
} from "../src/lib/payments/commission-engine";
import { canTransitionOrderStatus } from "../src/lib/payments/order-state";
import { shouldAttemptNxtFulfillment } from "../src/lib/payments/reconcile-order";

test("Order State Machine: allows forward transitions only and blocks out-of-order regressions", () => {
  // Normal happy path
  assert.equal(canTransitionOrderStatus("CREATED", "PENDING"), true);
  assert.equal(canTransitionOrderStatus("CREATED", "PAID"), true);
  assert.equal(canTransitionOrderStatus("PENDING", "PAID"), true);
  assert.equal(canTransitionOrderStatus("PAID", "SETTLED"), true);

  // Idempotent same-state transition rejected
  assert.equal(canTransitionOrderStatus("PAID", "PAID"), false);
  assert.equal(canTransitionOrderStatus("SETTLED", "SETTLED"), false);

  // Out-of-order PENDING or FAILED after PAID/SETTLED must be ignored
  assert.equal(canTransitionOrderStatus("PAID", "PENDING"), false);
  assert.equal(canTransitionOrderStatus("PAID", "FAILED"), false);
  assert.equal(canTransitionOrderStatus("PAID", "CREATED"), false);
  assert.equal(canTransitionOrderStatus("SETTLED", "PAID"), false);
  assert.equal(canTransitionOrderStatus("SETTLED", "FAILED"), false);

  // Recovery from FAILED -> PAID allowed if gateway later confirms capture
  assert.equal(canTransitionOrderStatus("FAILED", "PAID"), true);
  assert.equal(canTransitionOrderStatus("FAILED", "PENDING"), false);
});

test("shouldAttemptNxtFulfillment lets checkout_verify activate NXT even if webhook already recorded payment", () => {
  assert.equal(
    shouldAttemptNxtFulfillment({
      nxtFulfillmentStatus: undefined,
      source: "checkout_verify",
      packageId: "pkg_1",
    }),
    true
  );
  assert.equal(
    shouldAttemptNxtFulfillment({
      nxtFulfillmentStatus: "completed",
      source: "checkout_verify",
      packageId: "pkg_1",
    }),
    false
  );
  assert.equal(
    shouldAttemptNxtFulfillment({
      nxtFulfillmentStatus: "processing",
      source: "checkout_verify",
      packageId: "pkg_1",
    }),
    false
  );
  assert.equal(
    shouldAttemptNxtFulfillment({
      nxtFulfillmentStatus: undefined,
      source: "checkout_verify",
      packageId: "",
    }),
    false
  );
});

test("ensureCashfreeReturnUrl upgrades http://localhost in production to https://", () => {
  const localUrl = "http://localhost:9002/pay?id=cust1&order_id=cf_es_1";
  assert.equal(ensureCashfreeReturnUrl(localUrl, "sandbox"), localUrl);
  assert.equal(
    ensureCashfreeReturnUrl(localUrl, "production"),
    "https://cablekhata.navanidhi.org/pay?id=cust1&order_id=cf_es_1"
  );
  assert.equal(
    ensureCashfreeReturnUrl("https://sony.navanidhi.org/pay?id=cust1", "production"),
    "https://sony.navanidhi.org/pay?id=cust1"
  );
});

test("Easy Split Order Client: sends order_splits and allows ALL payment methods (no UPI-only restriction)", async () => {
  const prevFetch = globalThis.fetch;
  const prevId = process.env.CASHFREE_APP_ID;
  const prevSec = process.env.CASHFREE_SECRET_KEY;
  const prevEnv = process.env.CASHFREE_ENV;
  let capturedBody: Record<string, any> = {};
  let capturedUrl = "";

  try {
    process.env.CASHFREE_APP_ID = "TEST_MASTER_ID";
    process.env.CASHFREE_SECRET_KEY = "cfsk_ma_test_master_secret";
    process.env.CASHFREE_ENV = "sandbox";

    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body || "{}"));
      return new Response(
        JSON.stringify({
          order_id: capturedBody.order_id,
          payment_session_id: "session_test_12345",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const split = calculateCommissionSplit(
      300,
      { feeType: "PERCENTAGE", feeValue: 2, passPgFeesToVendor: false },
      "global_default"
    );

    const res = await createCashfreeSplitOrder({
      orderId: "cf_es_cust1_1700000",
      amountInRupees: split.grossAmount,
      customerId: "cust1",
      customerName: "Test Subscriber",
      customerPhone: "9876543210",
      customerDocId: "cust1",
      customerCode: "1001",
      returnUrl: "https://cablekhata.navanidhi.org/pay?id=cust1",
      vendorId: "ck_op1",
      operatorShare: split.operatorShare,
    });

    assert.equal(capturedUrl, "https://sandbox.cashfree.com/pg/orders");
    assert.equal(res.paymentSessionId, "session_test_12345");
    assert.equal(capturedBody.order_amount, 300);
    assert.equal(capturedBody.order_meta?.payment_methods, undefined);
    assert.deepEqual(capturedBody.order_splits, [
      {
        vendor_id: "ck_op1",
        amount: 294,
        tags: { customerDocId: "cust1", customerId: "1001" },
      },
    ]);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevId !== undefined) process.env.CASHFREE_APP_ID = prevId;
    else delete process.env.CASHFREE_APP_ID;
    if (prevSec !== undefined) process.env.CASHFREE_SECRET_KEY = prevSec;
    else delete process.env.CASHFREE_SECRET_KEY;
    if (prevEnv !== undefined) process.env.CASHFREE_ENV = prevEnv;
    else delete process.env.CASHFREE_ENV;
  }
});

test("Commission Snapshot Immutability: changing global rate does not affect an already-snapshotted order", () => {
  // Order created when global rate was 2%
  const { rule: initialRule, source: initialSource } = selectActiveCommissionRule({
    operatorOverride: null,
    globalDefault: { feeType: "PERCENTAGE", feeValue: 2, passPgFeesToVendor: false },
  });
  const orderSnapshot = calculateCommissionSplit(400, initialRule, initialSource);
  assert.equal(orderSnapshot.commissionAmount, 8);
  assert.equal(orderSnapshot.operatorShare, 392);

  // Later Super-Admin changes global rate to ₹20 flat -> in-flight snapshot remains 8 / 392
  const { rule: updatedRule, source: updatedSource } = selectActiveCommissionRule({
    operatorOverride: null,
    globalDefault: { feeType: "FLAT", feeValue: 20, passPgFeesToVendor: false },
  });
  const newOrderSplit = calculateCommissionSplit(400, updatedRule, updatedSource);
  assert.equal(newOrderSplit.commissionAmount, 20);
  assert.equal(newOrderSplit.operatorShare, 380);
  assert.equal(orderSnapshot.commissionAmount, 8);
  assert.equal(orderSnapshot.operatorShare, 392);
});
