import assert from "node:assert/strict";
import test from "node:test";
import {
  bankChangeRequestSchema,
  canTransitionBankChangeStatus,
  hasForbiddenContactMutationFields,
  maskEmailAddress,
} from "../src/lib/cashfree/bank-change-service";
import {
  generateNumericOtp,
  hashOtp,
  verifyOtpHash,
} from "../src/lib/auth/otp-crypto";

test("bankChangeRequestSchema normalizes whitespace/IFSC and validates bank details", () => {
  const valid = bankChangeRequestSchema.safeParse({
    accountNumber: "1234 5678 9012",
    accountHolder: "  Sri Sai Cable Network  ",
    ifsc: "ubin0000123",
    reason: "Migrating primary settlement account",
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.accountNumber, "123456789012");
    assert.equal(valid.data.accountHolder, "Sri Sai Cable Network");
    assert.equal(valid.data.ifsc, "UBIN0000123");
    assert.equal(valid.data.reason, "Migrating primary settlement account");
  }

  const badAccount = bankChangeRequestSchema.safeParse({
    accountNumber: "12345",
    accountHolder: "Test Holder",
    ifsc: "UBIN0000123",
  });
  assert.equal(badAccount.success, false);

  const badIfsc = bankChangeRequestSchema.safeParse({
    accountNumber: "123456789012",
    accountHolder: "Test Holder",
    ifsc: "UBIN1234567", // 5th char must be 0
  });
  assert.equal(badIfsc.success, false);
});

test("hasForbiddenContactMutationFields blocks simultaneous phone/email changes", () => {
  assert.equal(
    hasForbiddenContactMutationFields({
      accountNumber: "123456789012",
      accountHolder: "Operator Name",
      ifsc: "UBIN0000123",
    }),
    false
  );

  for (const field of ["phone", "payoutPhone", "newPhone", "email", "payoutEmail", "newEmail"]) {
    assert.equal(
      hasForbiddenContactMutationFields({
        accountNumber: "123456789012",
        [field]: "9876543210",
      }),
      true,
      `Expected ${field} to be blocked`
    );
  }

  // Empty strings / null / undefined should not trigger false positives
  assert.equal(hasForbiddenContactMutationFields({ phone: "   ", email: null }), false);
});

test("canTransitionBankChangeStatus enforces 2-step gate (blocks skipping OTP)", () => {
  assert.equal(canTransitionBankChangeStatus("PENDING_OTP", "PENDING_ADMIN_APPROVAL"), true);
  assert.equal(canTransitionBankChangeStatus("PENDING_OTP", "EXPIRED"), true);
  // CRITICAL: Never allow jumping directly from PENDING_OTP to APPROVED/REJECTED
  assert.equal(canTransitionBankChangeStatus("PENDING_OTP", "APPROVED"), false);
  assert.equal(canTransitionBankChangeStatus("PENDING_OTP", "REJECTED"), false);

  assert.equal(canTransitionBankChangeStatus("PENDING_ADMIN_APPROVAL", "APPROVED"), true);
  assert.equal(canTransitionBankChangeStatus("PENDING_ADMIN_APPROVAL", "REJECTED"), true);
  assert.equal(canTransitionBankChangeStatus("PENDING_ADMIN_APPROVAL", "PENDING_OTP"), false);

  // Terminal states cannot transition anywhere
  for (const terminal of ["APPROVED", "REJECTED", "EXPIRED"] as const) {
    assert.equal(canTransitionBankChangeStatus(terminal, "APPROVED"), false);
    assert.equal(canTransitionBankChangeStatus(terminal, "PENDING_ADMIN_APPROVAL"), false);
  }
});

test("maskEmailAddress hides local-part characters cleanly", () => {
  assert.equal(maskEmailAddress("jayaprakash@gmail.com"), "ja***@gmail.com");
  assert.equal(maskEmailAddress("a@b.com"), "a***@b.com");
  assert.equal(maskEmailAddress("invalid"), "***");
});

test("hashOtp + verifyOtpHash match valid OTPs and reject wrong OTPs or emails", () => {
  const otp = generateNumericOtp();
  assert.match(otp, /^\d{6}$/);

  const secret = "test-bank-change-otp-secret";
  const expected = hashOtp("operator@example.com", otp, secret);
  assert.equal(verifyOtpHash(expected, hashOtp("operator@example.com", otp, secret)), true);
  assert.equal(verifyOtpHash(expected, hashOtp("operator@example.com", "000000", secret)), otp === "000000");
  assert.equal(verifyOtpHash(expected, hashOtp("other@example.com", otp, secret)), false);
  assert.equal(verifyOtpHash(expected, "short"), false);
});
