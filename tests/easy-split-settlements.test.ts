import assert from "node:assert/strict";
import test from "node:test";
import {
  computeOperatorMoneySummary,
  extractCashfreeOrderSettlementInfo,
} from "../src/lib/cashfree/settlement-summary";

test("computeOperatorMoneySummary computes gross, fee, net share, settled and pending from live Cashfree balance", () => {
  const summary = computeOperatorMoneySummary({
    orders: [
      {
        orderId: "cf_es_1",
        customerDocId: "c1",
        status: "SETTLED",
        grossAmount: 500,
        platformCommission: 10,
        operatorShare: 490,
      },
      {
        orderId: "cf_es_2",
        customerDocId: "c2",
        status: "PAID",
        grossAmount: 300,
        platformCommission: 6,
        operatorShare: 294,
      },
      // Failed/created orders must be excluded
      {
        orderId: "cf_es_3",
        customerDocId: "c3",
        status: "FAILED",
        grossAmount: 400,
        platformCommission: 8,
        operatorShare: 392,
      },
    ],
    settlements: [
      {
        id: "v1_101",
        settlementId: "101",
        utr: "UTR123456",
        status: "SUCCESS",
        settlementAmount: 490,
        amountSettled: 490,
        serviceCharge: 0,
        serviceTax: 0,
      },
    ],
    liveVendorUnsettled: 294,
  });

  assert.equal(summary.grossCollected, 800);
  assert.equal(summary.platformCommissionTotal, 16);
  assert.equal(summary.netOperatorShareTotal, 784);
  assert.equal(summary.pendingSettlementAmount, 294);
  assert.equal(summary.settledAmount, 490);
  assert.equal(summary.totalOrdersCount, 2);
  assert.equal(summary.settledOrdersCount, 1);
  assert.equal(summary.pendingOrdersCount, 1);
  assert.equal(summary.balanceSource, "cashfree_live");
  assert.equal(summary.settledBatchesTotal, 490);
});

test("computeOperatorMoneySummary falls back cleanly to ledger totals when Cashfree balance is unavailable", () => {
  const summary = computeOperatorMoneySummary({
    orders: [
      {
        orderId: "cf_es_1",
        customerDocId: "c1",
        status: "PAID",
        grossAmount: 400,
        platformCommission: 5,
        operatorShare: 395,
      },
      {
        orderId: "cf_es_2",
        customerDocId: "c2",
        status: "SETTLED",
        grossAmount: 200,
        platformCommission: 5,
        operatorShare: 195,
      },
    ],
    settlements: [],
    liveVendorUnsettled: null,
  });

  assert.equal(summary.grossCollected, 600);
  assert.equal(summary.platformCommissionTotal, 10);
  assert.equal(summary.netOperatorShareTotal, 590);
  assert.equal(summary.pendingSettlementAmount, 395);
  assert.equal(summary.settledAmount, 195);
  assert.equal(summary.balanceSource, "ledger_computed");
});

test("extractCashfreeOrderSettlementInfo matches vendor split and reads UTR & settlement ID", () => {
  const info = extractCashfreeOrderSettlementInfo(
    {
      vendor_splits: [
        {
          vendor_id: "ck_other",
          vendor_split_amount: 100,
          status: "PENDING",
        },
        {
          vendor_id: "ck_op1",
          vendor_split_amount: 294,
          vendor_settlement_id: "54878",
          vendor_settlement_utr: "1704714278653975",
          status: "SUCCESS",
        },
      ],
    },
    "ck_op1"
  );

  assert.equal(info.settled, true);
  assert.equal(info.status, "SETTLED");
  assert.equal(info.settlementId, "54878");
  assert.equal(info.utr, "1704714278653975");
  assert.equal(info.settledAmount, 294);
});
