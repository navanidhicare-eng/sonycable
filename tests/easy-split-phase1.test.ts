import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCashfreeVendorId,
  createEasySplitVendor,
  getMasterCashfreeConfig,
  maskBankAccount,
  maskPanNumber,
  normalizeVendorKycStatus,
  validateOnboardVendorInput,
} from "../src/lib/cashfree/easy-split-client";

test("Easy Split Vendor ID: sanitizes tenant ID cleanly", () => {
  assert.equal(buildCashfreeVendorId("IUesl1qhCpV2gT7KLOLNKidPile2"), "ck_IUesl1qhCpV2gT7KLOLNKidPile2");
  assert.equal(buildCashfreeVendorId("op@123!"), "ck_op123");
  assert.throws(() => buildCashfreeVendorId("!!!"));
});

test("Easy Split Masking: hides full account number and PAN digits", () => {
  const maskedAcct = maskBankAccount("12345678901234");
  assert.ok(maskedAcct.endsWith("1234"));
  assert.ok(!maskedAcct.includes("123456"));

  const maskedPan = maskPanNumber("abcde1234f");
  assert.equal(maskedPan, "AB••••••4F");
  assert.ok(!maskedPan.includes("CDE123"));
});

test("Easy Split KYC Status Normalization: maps Cashfree states accurately", () => {
  assert.equal(normalizeVendorKycStatus("ACTIVE"), "ACTIVE");
  assert.equal(normalizeVendorKycStatus("IN_BENE_CREATION"), "IN_PROGRESS");
  assert.equal(normalizeVendorKycStatus("IN_KYC_REVIEW"), "IN_PROGRESS");
  assert.equal(normalizeVendorKycStatus("IN_BANK_VALIDATION"), "IN_PROGRESS");
  assert.equal(normalizeVendorKycStatus("IN_PROGRESS"), "IN_PROGRESS");
  assert.equal(normalizeVendorKycStatus("UNDER_REVIEW"), "IN_PROGRESS");
  assert.equal(normalizeVendorKycStatus("ACTION_REQUIRED"), "ACTION_REQUIRED");
  assert.equal(normalizeVendorKycStatus("BANK_VALIDATION_FAILED"), "ACTION_REQUIRED");
  assert.equal(normalizeVendorKycStatus("BENE_CREATION_FAILED"), "ACTION_REQUIRED");
  assert.equal(normalizeVendorKycStatus("REJECTED"), "ACTION_REQUIRED");
  assert.equal(normalizeVendorKycStatus("BLOCKED"), "BLOCKED");
});

test("Vendor Onboarding Zod Validator: accepts valid Indian PAN/IFSC/Bank & rejects invalid inputs", () => {
  const valid = validateOnboardVendorInput({
    name: "Sri Sai Cable Network",
    email: "owner@example.com",
    phone: "+91 9876543210",
    accountNumber: "1234 5678 9012",
    accountHolder: "Prasad Rao",
    ifsc: "hdfc0001234",
    pan: "abcde1234f",
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.phone, "9876543210");
    assert.equal(valid.data.accountNumber, "123456789012");
    assert.equal(valid.data.ifsc, "HDFC0001234");
    assert.equal(valid.data.pan, "ABCDE1234F");
  }

  // Bad PAN format rejected
  const badPan = validateOnboardVendorInput({
    name: "Test",
    email: "owner@example.com",
    phone: "9876543210",
    accountNumber: "1234567890",
    accountHolder: "Test Owner",
    ifsc: "HDFC0001234",
    pan: "INVALID123",
  });
  assert.equal(badPan.success, false);

  // Bad IFSC rejected
  const badIfsc = validateOnboardVendorInput({
    name: "Test",
    email: "owner@example.com",
    phone: "9876543210",
    accountNumber: "1234567890",
    accountHolder: "Test Owner",
    ifsc: "HDFC1234567",
    pan: "ABCDE1234F",
  });
  assert.equal(badIfsc.success, false);

  // Too short account number rejected
  const shortAcct = validateOnboardVendorInput({
    name: "Test",
    email: "owner@example.com",
    phone: "9876543210",
    accountNumber: "12345",
    accountHolder: "Test Owner",
    ifsc: "HDFC0001234",
    pan: "ABCDE1234F",
  });
  assert.equal(shortAcct.success, false);
});

test("Easy Split Config: rejects cfsk_ma_prod_ secret when CASHFREE_ENV=sandbox", () => {
  const prevId = process.env.CASHFREE_APP_ID;
  const prevSec = process.env.CASHFREE_SECRET_KEY;
  const prevEnv = process.env.CASHFREE_ENV;
  try {
    process.env.CASHFREE_APP_ID = "1552789e2490a0f59acf94be2bf9872551";
    process.env.CASHFREE_SECRET_KEY = "cfsk_ma_prod_dummy_secret";
    process.env.CASHFREE_ENV = "sandbox";
    assert.throws(() => getMasterCashfreeConfig(), /CASHFREE_ENV=production/);
  } finally {
    if (prevId !== undefined) process.env.CASHFREE_APP_ID = prevId;
    else delete process.env.CASHFREE_APP_ID;
    if (prevSec !== undefined) process.env.CASHFREE_SECRET_KEY = prevSec;
    else delete process.env.CASHFREE_SECRET_KEY;
    if (prevEnv !== undefined) process.env.CASHFREE_ENV = prevEnv;
    else delete process.env.CASHFREE_ENV;
  }
});

test("Easy Split Client: createEasySplitVendor sends Telecom, INDIVIDUAL & dashboard_access=false", async () => {
  const prevFetch = globalThis.fetch;
  const prevId = process.env.CASHFREE_APP_ID;
  const prevSec = process.env.CASHFREE_SECRET_KEY;
  const prevEnv = process.env.CASHFREE_ENV;
  let capturedBody: Record<string, any> = {};
  let capturedUrl = "";

  try {
    process.env.CASHFREE_APP_ID = "TEST_APP_ID";
    process.env.CASHFREE_SECRET_KEY = "cfsk_ma_test_dummy_secret";
    process.env.CASHFREE_ENV = "sandbox";

    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body || "{}"));
      return new Response(
        JSON.stringify({ vendor_id: "ck_op1", status: "IN_BENE_CREATION" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const res = await createEasySplitVendor({
      vendorId: "ck_op1",
      name: "PRASAD OPERATOR",
      email: "op@example.com",
      phone: "9876543210",
      accountNumber: "123456789012",
      accountHolder: "PRASAD OPERATOR",
      ifsc: "IOBA0000371",
      pan: "ABCDE1234F",
    });

    assert.equal(res.vendor_id, "ck_op1");
    assert.equal(capturedUrl, "https://sandbox.cashfree.com/pg/easy-split/vendors");
    assert.equal(capturedBody.dashboard_access, false);
    assert.equal(capturedBody.verify_account, false);
    assert.equal(capturedBody.schedule_option, undefined);
    assert.equal(capturedBody.kyc_details?.account_type, "INDIVIDUAL");
    assert.equal(capturedBody.kyc_details?.business_type, "Telecom");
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
