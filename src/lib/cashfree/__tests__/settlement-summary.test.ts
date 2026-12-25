import test from "node:test";
import assert from "node:assert/strict";
import { extractCashfreeOrderSettlementInfo } from "../settlement-summary";

test("marks order SETTLED when Cashfree vendors[] has a numeric settlement_id", () => {
  const raw = {
    settlement: {
      cf_settlement_id: 5115928568,
      settlement_amount: 8.29,
      transfer_utr: "UTIBN62026122121715486",
    },
    vendors: [
      {
        vendor_id: "ck_NrZQtT9Gb9dVrr1vG3aYblOMJWr1",
        settlement_id: 8950386,
        settlement_amount: 291,
        settlement_eligibility_date: "2026-12-21 08:00:00",
      },
    ],
  };

  const info = extractCashfreeOrderSettlementInfo(raw, "ck_NrZQtT9Gb9dVrr1vG3aYblOMJWr1");
  assert.equal(info.settled, true);
  assert.equal(info.status, "SETTLED");
  assert.equal(info.settlementId, "8950386");
  assert.equal(info.utr, "UTIBN62026122121715486");
  assert.equal(info.settledAmount, 291);
});

test("keeps order PENDING when Cashfree vendors[].settlement_id is null even if master settlement exists", () => {
  const raw = {
    settlement: {
      cf_settlement_id: 5133454533,
      settlement_amount: 8.27,
      transfer_utr: "UTIBN62026122455511534",
    },
    vendors: [
      {
        vendor_id: "ck_NrZQtT9Gb9dVrr1vG3aYblOMJWr1",
        settlement_id: null,
        settlement_amount: 340.9,
        settlement_eligibility_date: "2026-12-25 08:00:00",
      },
    ],
  };

  const info = extractCashfreeOrderSettlementInfo(raw, "ck_NrZQtT9Gb9dVrr1vG3aYblOMJWr1");
  assert.equal(info.settled, false);
  assert.equal(info.status, "PENDING");
  assert.equal(info.settlementId, null);
  assert.equal(info.utr, null);
});
