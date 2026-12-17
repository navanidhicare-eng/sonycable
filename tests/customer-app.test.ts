import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { encryptNxtCredentials, decryptNxtCredentials } from "../src/lib/crypto/nxt-cipher";
import { parseNxtChunkedJson } from "../src/lib/nxt/server-client";
import { computeSelfRechargeQuote } from "../src/lib/payments/self-recharge";
import {
  validateSaasPaymentMatch,
  resolveAuthoritativeRechargePackage,
} from "../src/lib/payments/intent-validator";
import { CashfreeGateway } from "../src/lib/payments/cashfree-gateway";
import { NextRequest } from "next/server";
import { buildCorsHeaders, validateNxtProxyEndpoint } from "../src/lib/server-auth";
import {
  CUSTOMER_SESSION_COOKIE,
  extractCustomerToken,
  isHighEntropyDocId,
  signCustomerToken,
  verifyCustomerToken,
} from "../src/lib/crypto/customer-token";
import { checkRateLimit, checkRetrackRateLimit } from "../src/lib/rate-limit";
import { computeLogExpiryDate, LOG_RETENTION_DAYS, redactSensitiveData } from "../src/lib/system-logger";

process.env.NXT_CONFIG_SECRET = crypto.randomBytes(32).toString("hex");

test("NXT Cipher: encrypts and decrypts credentials roundtrip", () => {
  const sampleUser = "TEST_LCO_0001";
  const samplePass = `test-${crypto.randomBytes(6).toString("hex")}`;
  const token = encryptNxtCredentials({ username: sampleUser, password: samplePass });
  assert.ok(token.startsWith("v1:"));
  assert.ok(!token.includes(sampleUser));
  assert.ok(!token.includes(samplePass));

  const decoded = decryptNxtCredentials(token);
  assert.equal(decoded.username, sampleUser);
  assert.equal(decoded.password, samplePass);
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

test("NXT Cipher: decrypts legacy Cashfree-secret-encrypted blob after NXT_CONFIG_SECRET rotation", () => {
  const prevNxt = process.env.NXT_CONFIG_SECRET;
  const prevCf = process.env.CASHFREE_SECRET_KEY;
  try {
    delete process.env.NXT_CONFIG_SECRET;
    process.env.CASHFREE_SECRET_KEY = "legacy_cf_secret_key_for_rotation_test";
    const legacyBlob = encryptNxtCredentials({ username: "LCO999", password: "OldPassword!" });

    // Now simulate adding a dedicated NXT_CONFIG_SECRET
    process.env.NXT_CONFIG_SECRET = "new_dedicated_nxt_config_secret_32bytes";
    const decoded = decryptNxtCredentials(legacyBlob);
    assert.equal(decoded.username, "LCO999");
    assert.equal(decoded.password, "OldPassword!");
  } finally {
    if (prevNxt !== undefined) process.env.NXT_CONFIG_SECRET = prevNxt;
    else delete process.env.NXT_CONFIG_SECRET;
    if (prevCf !== undefined) process.env.CASHFREE_SECRET_KEY = prevCf;
    else delete process.env.CASHFREE_SECRET_KEY;
  }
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

test("SaaS Intent Validation: blocks underpayment and tenant mismatch", () => {
  // Rejects paying ₹299 for a ₹2999 yearly plan
  assert.throws(() =>
    validateSaasPaymentMatch({
      intentData: { mode: "saas", tenantId: "t1", planId: "yearly", expectedAmount: 2999, durationDays: 365 },
      tenantId: "t1",
      planId: "yearly",
      planPriceInRupees: 2999,
      planDurationDays: 365,
      verifiedAmountInRupees: 299,
      verifiedCustomerDocId: "t1",
    })
  );

  // Rejects tenant mismatch
  assert.throws(() =>
    validateSaasPaymentMatch({
      intentData: null,
      tenantId: "t2",
      planId: "monthly",
      planPriceInRupees: 299,
      planDurationDays: 30,
      verifiedAmountInRupees: 299,
      verifiedCustomerDocId: "t1",
    })
  );

  // Valid match uses authoritative intent plan even if client requested a different plan
  const valid = validateSaasPaymentMatch({
    intentData: { mode: "saas", tenantId: "t1", planId: "monthly", expectedAmount: 299, durationDays: 30 },
    tenantId: "t1",
    planId: "yearly",
    planPriceInRupees: 2999,
    planDurationDays: 365,
    verifiedAmountInRupees: 299,
    verifiedCustomerDocId: "t1",
  });
  assert.equal(valid.authoritativePlanId, "monthly");
  assert.equal(valid.authoritativeDurationDays, 30);
});

test("Recharge Intent Resolver: rejects missing, due_only, or cross-customer intents", () => {
  assert.equal(resolveAuthoritativeRechargePackage(null, "cust1"), "");
  assert.equal(
    resolveAuthoritativeRechargePackage({ mode: "due_only", customerDocId: "cust1", packageId: "pkg1" }, "cust1"),
    ""
  );
  assert.equal(
    resolveAuthoritativeRechargePackage({ mode: "recharge", customerDocId: "cust2", packageId: "pkg1" }, "cust1"),
    ""
  );
  assert.equal(
    resolveAuthoritativeRechargePackage({ mode: "recharge", customerDocId: "cust1", packageId: "pkg1" }, "cust1"),
    "pkg1"
  );
});

test("NXT Proxy Path Validator: blocks host smuggling and accepts relative NXT routes", () => {
  assert.equal(validateNxtProxyEndpoint("/lco/v1/cart/checkout"), "/lco/v1/cart/checkout");
  assert.throws(() => validateNxtProxyEndpoint("@evil.com/steal"));
  assert.throws(() => validateNxtProxyEndpoint("//evil.com/steal"));
  assert.throws(() => validateNxtProxyEndpoint("https://evil.com"));
  assert.throws(() => validateNxtProxyEndpoint("/lco/../admin"));
});

test("Sliding Window Rate Limiter: enforces cap and resets after window", () => {
  const t0 = 1_700_000_000_000;
  const k = `test_bucket_${Date.now()}`;
  assert.equal(checkRateLimit(k, 2, 60_000, t0).allowed, true);
  assert.equal(checkRateLimit(k, 2, 60_000, t0 + 1000).allowed, true);
  assert.equal(checkRateLimit(k, 2, 60_000, t0 + 2000).allowed, false);
  assert.equal(checkRateLimit(k, 2, 60_000, t0 + 61_000).allowed, true);
});

test("Per-Tenant Cashfree Webhook: verifies HMAC using operator override secret", async () => {
  const tenantSecret = "cfsk_ma_test_operator_secret_12345";
  const gw = new CashfreeGateway({
    appId: "TEST12345",
    secretKey: tenantSecret,
    environment: "sandbox",
  });

  const payload = JSON.stringify({
    type: "PAYMENT_SUCCESS_WEBHOOK",
    data: {
      order: {
        order_id: "cf_sony_cust1_123",
        order_amount: 350,
        order_tags: { customerDocId: "cust1" },
      },
      payment: {
        cf_payment_id: "99887766",
        payment_status: "SUCCESS",
        payment_amount: 350,
        payment_group: "UPI",
      },
    },
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = crypto.createHmac("sha256", tenantSecret).update(`${ts}${payload}`).digest("base64");
  const headers = new Headers({ "x-webhook-timestamp": ts, "x-webhook-signature": sig });

  const verified = await gw.verifyAndParseWebhook(payload, headers);
  assert.ok(verified);
  assert.equal(verified.customerDocId, "cust1");
  assert.equal(verified.amountInRupees, 350);
  assert.equal(verified.paymentId, "99887766");

  // Tampered signature must fail
  const badHeaders = new Headers({ "x-webhook-timestamp": ts, "x-webhook-signature": "invalidsig==" });
  await assert.rejects(() => gw.verifyAndParseWebhook(payload, badHeaders));
});

test("System Logger: redacts secrets, passwords, tokens, and signatures", () => {
  const safe = redactSensitiveData({
    orderId: "cf_ord_1",
    password: "SuperSecretPassword",
    keySecret: "cfsk_12345",
    nested: {
      authorization: "Bearer abc.def.ghi",
      encryptedCreds: "v1:aa:bb:cc",
      signature: "sig123",
      packageId: "pkg_1",
    },
  }) as Record<string, any>;

  assert.equal(safe.orderId, "cf_ord_1");
  assert.equal(safe.password, "[REDACTED]");
  assert.equal(safe.keySecret, "[REDACTED]");
  assert.equal(safe.nested.authorization, "[REDACTED]");
  assert.equal(safe.nested.encryptedCreds, "[REDACTED]");
  assert.equal(safe.nested.signature, "[REDACTED]");
  assert.equal(safe.nested.packageId, "pkg_1");
});

test("System Logger: computes 90-day TTL expiration timestamp", () => {
  const now = 1_700_000_000_000;
  const exp = computeLogExpiryDate(LOG_RETENTION_DAYS, now);
  assert.equal(exp.getTime() - now, 90 * 24 * 60 * 60 * 1000);
});

test("Operator CORS Allowlist: echoes trusted origins and blocks arbitrary domains", () => {
  const localReq = new NextRequest("http://localhost:9002/api/operator/payment-config", {
    headers: { origin: "http://localhost:9002" },
  });
  assert.equal(buildCorsHeaders(localReq)["Access-Control-Allow-Origin"], "http://localhost:9002");

  const prodReq = new NextRequest("https://cablekhata.navanidhi.org/api/operator/nxt-config", {
    headers: { origin: "https://cablekhata.navanidhi.org" },
  });
  assert.equal(buildCorsHeaders(prodReq)["Access-Control-Allow-Origin"], "https://cablekhata.navanidhi.org");

  const evilReq = new NextRequest("https://cablekhata.navanidhi.org/api/operator/payment-config", {
    headers: { origin: "https://evil-phishing-site.com" },
  });
  const evilCors = buildCorsHeaders(evilReq)["Access-Control-Allow-Origin"];
  assert.notEqual(evilCors, "*");
  assert.notEqual(evilCors, "https://evil-phishing-site.com");
  assert.equal(evilCors, "https://cablekhata.navanidhi.org");
});

test("Customer Tokens: signs, verifies, and blocks IDOR, tampering, and expiry", () => {
  const t0 = 1_700_000_000_000;
  const tok = signCustomerToken("cust_doc_abc123", "portal", 3600, t0);

  // Valid match
  const ok = verifyCustomerToken(tok, "cust_doc_abc123", ["portal"], t0 + 1000);
  assert.ok(ok);
  assert.equal(ok.customerDocId, "cust_doc_abc123");
  assert.equal(ok.scope, "portal");

  // Cross-customer IDOR attempt fails
  assert.equal(verifyCustomerToken(tok, "cust_doc_OTHER", ["portal"], t0 + 1000), null);

  // Wrong scope fails
  assert.equal(verifyCustomerToken(tok, "cust_doc_abc123", ["action"], t0 + 1000), null);

  // Expired fails
  assert.equal(verifyCustomerToken(tok, "cust_doc_abc123", ["portal"], t0 + 3605 * 1000), null);

  // Tampered signature or payload fails
  const parts = tok.split(".");
  parts[2] = parts[2].slice(0, -2) + (parts[2].endsWith("AA") ? "BB" : "AA");
  assert.equal(verifyCustomerToken(parts.join("."), "cust_doc_abc123", ["portal"], t0 + 1000), null);
});

test("Customer DocId Entropy Check: allows random Firestore IDs and blocks sequential numeric IDs", () => {
  assert.equal(isHighEntropyDocId("VwPdVe0F7PtZ6mmpCfq"), true);
  assert.equal(isHighEntropyDocId("69"), false);
  assert.equal(isHighEntropyDocId("1055"), false);
  assert.equal(isHighEntropyDocId("cust_12"), false);
  assert.equal(isHighEntropyDocId("12345678901234567890"), false);
});

test("Customer Token Extraction: reads header, query, or HttpOnly session cookie", () => {
  const reqHeader = new NextRequest("https://cablekhata.navanidhi.org/api/customer/portal?id=c1", {
    headers: { "x-customer-token": "tok_hdr" },
  });
  assert.equal(extractCustomerToken(reqHeader), "tok_hdr");

  const reqQuery = new NextRequest("https://cablekhata.navanidhi.org/api/customer/passbook?id=c1&token=tok_qry");
  assert.equal(extractCustomerToken(reqQuery), "tok_qry");

  const reqCookie = new NextRequest("https://cablekhata.navanidhi.org/api/customer/portal?id=c1", {
    headers: { cookie: `${CUSTOMER_SESSION_COOKIE}=tok_ck` },
  });
  assert.equal(extractCustomerToken(reqCookie), "tok_ck");
});
