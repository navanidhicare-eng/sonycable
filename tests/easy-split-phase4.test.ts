import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  verifyCashfreeRawWebhook,
  verifyWebhookTimestampWithinWindow,
  WEBHOOK_REPLAY_WINDOW_MS,
} from "../src/lib/payments/webhook-processor";

function signPayload(rawBody: string, ts: string, secret: string) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${ts}${rawBody}`, "utf8")
    .digest("base64");
}

test("Webhook Timestamp Replay Guard: accepts within 5 minutes & rejects stale/future replays", () => {
  const nowMs = 1_700_000_000_000;
  const freshSec = String(Math.floor(nowMs / 1000) - 60);
  const freshMs = String(nowMs - 60_000);
  assert.equal(verifyWebhookTimestampWithinWindow(freshSec, nowMs).valid, true);
  assert.equal(verifyWebhookTimestampWithinWindow(freshMs, nowMs).valid, true);

  const expiredSec = String(Math.floor((nowMs - WEBHOOK_REPLAY_WINDOW_MS - 10_000) / 1000));
  assert.equal(verifyWebhookTimestampWithinWindow(expiredSec, nowMs).valid, false);

  const futureMs = String(nowMs + WEBHOOK_REPLAY_WINDOW_MS + 10_000);
  assert.equal(verifyWebhookTimestampWithinWindow(futureMs, nowMs).valid, false);

  assert.equal(verifyWebhookTimestampWithinWindow("", nowMs).valid, false);
  assert.equal(verifyWebhookTimestampWithinWindow("invalid", nowMs).valid, false);
});

test("Raw-Body Webhook Verifier: verifies unparsed payload HMAC & rejects whitespace mutation after signing", () => {
  const nowMs = 1_700_000_000_000;
  const ts = String(nowMs);
  const secret = "cfsk_ma_test_master_secret_key";
  const rawBody = '{"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"order":{"order_id":"cf_es_1"}}}';
  const sig = signPayload(rawBody, ts, secret);

  const ok = verifyCashfreeRawWebhook({
    rawBody,
    signature: sig,
    timestamp: ts,
    candidateSecrets: [secret],
    nowMs,
  });
  assert.equal(ok.valid, true);

  // Even harmless-looking JSON re-serialization (adding space) invalidates raw-body HMAC!
  const reserialized = JSON.stringify(JSON.parse(rawBody), null, 2);
  const modifiedCheck = verifyCashfreeRawWebhook({
    rawBody: reserialized,
    signature: sig,
    timestamp: ts,
    candidateSecrets: [secret],
    nowMs,
  });
  assert.equal(modifiedCheck.valid, false);

  // Replay older than 5 minutes fails even with valid HMAC signature
  const staleTs = String(nowMs - 6 * 60 * 1000);
  const staleSig = signPayload(rawBody, staleTs, secret);
  const staleCheck = verifyCashfreeRawWebhook({
    rawBody,
    signature: staleSig,
    timestamp: staleTs,
    candidateSecrets: [secret],
    nowMs,
  });
  assert.equal(staleCheck.valid, false);
  assert.match(staleCheck.reason || "", /replay/i);
});
