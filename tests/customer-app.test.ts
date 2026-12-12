import test from "node:test";
import assert from "node:assert/strict";
import { encryptNxtCredentials, decryptNxtCredentials } from "../src/lib/crypto/nxt-cipher";
import { parseNxtChunkedJson } from "../src/lib/nxt/server-client";
import { computeSelfRechargeQuote } from "../src/lib/payments/self-recharge";
import { checkRetrackRateLimit } from "../src/app/api/customer/retrack/route";

process.env.NXT_CONFIG_SECRET = "unit-test-secret-key-for-nxt-cipher-32bytes";

test("NXT Cipher: encrypts and decrypts credentials roundtrip", () => {
  const token = encryptNxtCredentials({ username: "LCO200031351", password: "Secret@123" });
  assert.ok(token.startsWith("v1:"));
  assert.ok(!token.includes("LCO200031351"));
  assert.ok(!token.includes("Secret@123"));

  const decoded = decryptNxtCredentials(token);
  assert.equal(decoded.username, "LCO200031351");
  assert.equal(decoded.password, "Secret@123");
});

test("NXT Cipher: rejects tampered ciphertext", () => {
  const token = encryptNxtCredentials({ username: "LCO1", password: "pw" });
  const parts = token.split(":");
  parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("00") ? "ff" : "00");
  assert.throws(() => decryptNxtCredentials(parts.join(":")));
});

test("NXT Cipher: rejects empty credentials", () => {
  assert.throws(() => encryptNxtCredentials({ username: "  ", password: "pw" }));
  assert.throws(() => encryptNxtCredentials({ username: "LCO", password: "" }));
});

test("NXT Chunked JSON Parser: parses multi-pack checkout response ending with null", () => {
  const sample = `{"completed":1,"total":3,"result":{"success":15414963,"planprice":150,"validity":"2027-01-10","activationid":"act1"}}/ r/ n{"completed":2,"total":3,"result":{"success":15414963,"planprice":0,"validity":"2027-01-10","activationid":"act2"}}/ r/ nnull`;
  const parsed = parseNxtChunkedJson(sample);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].result.activationid, "act1");
  assert.equal(parsed[1].result.activationid, "act2");
  assert.equal(parsed[0].result.validity, "2027-01-10");
});

test("NXT Chunked JSON Parser: handles braces inside string values", () => {
  const sample = `{"note":"pack {with} braces","result":{"success":1,"activationid":"a1"}}/ r/ nnull`;
  const parsed = parseNxtChunkedJson(sample);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].note, "pack {with} braces");
});

test("₹0 Balance Rule Quote: zero due pays exact pack price", () => {
  const q = computeSelfRechargeQuote(0, 300);
  assert.deepEqual(q, {
    pendingDue: 0,
    advanceCredit: 0,
    packagePrice: 300,
    payableAmount: 300,
    expectedFinalBalance: 0,
  });
});

test("₹0 Balance Rule Quote: pending due requires due + pack price", () => {
  const q = computeSelfRechargeQuote(600, 300);
  assert.deepEqual(q, {
    pendingDue: 600,
    advanceCredit: 0,
    packagePrice: 300,
    payableAmount: 900,
    expectedFinalBalance: 0,
  });
});

test("₹0 Balance Rule Quote: advance credit reduces payable amount", () => {
  const q = computeSelfRechargeQuote(-100, 300);
  assert.deepEqual(q, {
    pendingDue: 0,
    advanceCredit: 100,
    packagePrice: 300,
    payableAmount: 200,
    expectedFinalBalance: 0,
  });
});

test("₹0 Balance Rule Quote: large advance covers full pack price", () => {
  const q = computeSelfRechargeQuote(-500, 300);
  assert.deepEqual(q, {
    pendingDue: 0,
    advanceCredit: 500,
    packagePrice: 300,
    payableAmount: 0,
    expectedFinalBalance: -200,
  });
});

test("Self-Retrack Rate Limiter: enforces 10-min cooldown & 3/day cap", () => {
  const t0 = 1_700_000_000_000;
  assert.equal(checkRetrackRateLimit([], t0).allowed, true);

  // Within 10-min cooldown -> blocked
  const withinCooldown = checkRetrackRateLimit([t0], t0 + 5 * 60 * 1000);
  assert.equal(withinCooldown.allowed, false);

  // After 10-min cooldown -> allowed
  const afterCooldown = checkRetrackRateLimit([t0], t0 + 11 * 60 * 1000);
  assert.equal(afterCooldown.allowed, true);

  // 3 retracks in last 24h -> 4th blocked
  const threeInDay = [t0, t0 + 15 * 60_000, t0 + 30 * 60_000];
  const fourth = checkRetrackRateLimit(threeInDay, t0 + 60 * 60_000);
  assert.equal(fourth.allowed, false);

  // After 24h -> old entries pruned, allowed again
  const nextDay = checkRetrackRateLimit(threeInDay, t0 + 25 * 60 * 60_000);
  assert.equal(nextDay.allowed, true);
  assert.equal(nextDay.recent24h.length, 0);
});
