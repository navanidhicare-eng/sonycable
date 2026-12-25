import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateCommissionSplit,
  computeCustomerPlatformFee,
  normalizeCustomerPlatformFee,
  validateCustomerPlatformFee,
} from "../commission-engine";

test("defaults to 0 fee when config is missing or zero", () => {
  const res = computeCustomerPlatformFee(300, undefined);
  assert.equal(res.baseAmount, 300);
  assert.equal(res.feeAmount, 0);
  assert.equal(res.grossAmount, 300);
});

test("computes percentage fee with exact 2-decimal precision (no whole-rupee rounding)", () => {
  const res = computeCustomerPlatformFee(330, { feeType: "PERCENTAGE", feeValue: 2 });
  assert.equal(res.baseAmount, 330);
  assert.equal(res.feeAmount, 6.6);
  assert.equal(res.grossAmount, 336.6);
});

test("computes flat fee accurately", () => {
  const res = computeCustomerPlatformFee(300, { feeType: "FLAT", feeValue: 4.5 });
  assert.equal(res.baseAmount, 300);
  assert.equal(res.feeAmount, 4.5);
  assert.equal(res.grossAmount, 304.5);
});

test("platform commission on grossAmount covers PG fee with zero master loss", () => {
  const feeCalc = computeCustomerPlatformFee(300, { feeType: "PERCENTAGE", feeValue: 2 });
  const split = calculateCommissionSplit(
    feeCalc.grossAmount,
    { feeType: "PERCENTAGE", feeValue: 2, passPgFeesToVendor: false },
    "global_default"
  );
  // 300 + 6 = 306; 2% of 306 = 6.12; operatorShare = 299.88
  assert.equal(split.grossAmount, 306);
  assert.equal(split.commissionAmount, 6.12);
  assert.equal(split.operatorShare, 299.88);
});

test("rejects negative or over-cap fees and falls back safely in normalize", () => {
  assert.throws(() => validateCustomerPlatformFee({ feeType: "PERCENTAGE", feeValue: 10.5 }));
  assert.throws(() => validateCustomerPlatformFee({ feeType: "FLAT", feeValue: 26 }));
  assert.throws(() => validateCustomerPlatformFee({ feeType: "FLAT", feeValue: -1 }));

  const fallback = normalizeCustomerPlatformFee({ feeType: "FLAT", feeValue: 999 });
  assert.deepEqual(fallback, { feeType: "PERCENTAGE", feeValue: 0 });
});
