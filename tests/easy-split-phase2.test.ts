import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateCommissionSplit,
  selectActiveCommissionRule,
  validateCommissionRule,
} from "../src/lib/payments/commission-engine";

test("Commission Rule Validator: rejects negative fees & >100% rates, accepts ₹0 waiver", () => {
  assert.deepEqual(
    validateCommissionRule({ feeType: "PERCENTAGE", feeValue: 0, passPgFeesToVendor: false }),
    { feeType: "PERCENTAGE", feeValue: 0, passPgFeesToVendor: false }
  );
  assert.deepEqual(
    validateCommissionRule({ feeType: "FLAT", feeValue: 7.5, passPgFeesToVendor: true }),
    { feeType: "FLAT", feeValue: 7.5, passPgFeesToVendor: true }
  );

  assert.throws(() => validateCommissionRule({ feeType: "PERCENTAGE", feeValue: -1 }));
  assert.throws(() => validateCommissionRule({ feeType: "PERCENTAGE", feeValue: 100.5 }));
  assert.throws(() => validateCommissionRule({ feeType: "FLAT", feeValue: -5 }));
});

test("Commission Precedence: operator override beats global default", () => {
  const fromOverride = selectActiveCommissionRule({
    operatorOverride: { feeType: "FLAT", feeValue: 5, passPgFeesToVendor: false },
    globalDefault: { feeType: "PERCENTAGE", feeValue: 2, passPgFeesToVendor: false },
  });
  assert.equal(fromOverride.source, "operator_override");
  assert.equal(fromOverride.rule.feeType, "FLAT");
  assert.equal(fromOverride.rule.feeValue, 5);

  const fromGlobal = selectActiveCommissionRule({
    operatorOverride: null,
    globalDefault: { feeType: "PERCENTAGE", feeValue: 2, passPgFeesToVendor: true },
  });
  assert.equal(fromGlobal.source, "global_default");
  assert.equal(fromGlobal.rule.feeType, "PERCENTAGE");
  assert.equal(fromGlobal.rule.feeValue, 2);

  assert.throws(() =>
    selectActiveCommissionRule({ operatorOverride: null, globalDefault: null })
  );
});

test("Commission Split Calculator: computes exact rounded PERCENTAGE, FLAT & ₹0 splits and blocks >= bill", () => {
  // 1.5% on ₹299 => 4.485 -> 4.49; operatorShare = 294.51
  const pctSplit = calculateCommissionSplit(
    299,
    { feeType: "PERCENTAGE", feeValue: 1.5, passPgFeesToVendor: false },
    "global_default"
  );
  assert.equal(pctSplit.commissionAmount, 4.49);
  assert.equal(pctSplit.operatorShare, 294.51);
  assert.equal(Math.round((pctSplit.commissionAmount + pctSplit.operatorShare) * 100) / 100, 299);

  // ₹10 flat on ₹300 => fee 10, share 290
  const flatSplit = calculateCommissionSplit(
    300,
    { feeType: "FLAT", feeValue: 10, passPgFeesToVendor: false },
    "operator_override"
  );
  assert.equal(flatSplit.commissionAmount, 10);
  assert.equal(flatSplit.operatorShare, 290);

  // ₹0 waived fee on ₹300 => fee 0, share 300
  const zeroSplit = calculateCommissionSplit(
    300,
    { feeType: "FLAT", feeValue: 0, passPgFeesToVendor: false },
    "operator_override"
  );
  assert.equal(zeroSplit.commissionAmount, 0);
  assert.equal(zeroSplit.operatorShare, 300);

  // Rejects flat commission >= bill amount
  assert.throws(() =>
    calculateCommissionSplit(
      50,
      { feeType: "FLAT", feeValue: 50, passPgFeesToVendor: false },
      "global_default"
    )
  );
  assert.throws(() =>
    calculateCommissionSplit(
      50,
      { feeType: "FLAT", feeValue: 75, passPgFeesToVendor: false },
      "global_default"
    )
  );
});
