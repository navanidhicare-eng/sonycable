/**
 * Standalone Phase 4 Verification Script (Fast Idempotent Cashfree Webhook)
 *
 * Usage:
 *   node scripts/test-phase4-webhook.mjs
 */
import crypto from "node:crypto";
import fs from "node:fs";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:9002";

function loadWebhookSecret() {
  if (process.env.CASHFREE_WEBHOOK_SECRET || process.env.CASHFREE_SECRET_KEY) {
    return (process.env.CASHFREE_WEBHOOK_SECRET || process.env.CASHFREE_SECRET_KEY).trim();
  }
  const envFile = process.env.ENV_FILE || (fs.existsSync(".env.local") ? ".env.local" : ".env");
  if (!fs.existsSync(envFile)) return "";
  const lines = fs.readFileSync(envFile, "utf8").split(/\r?\n/);
  const map = Object.fromEntries(
    lines
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => [l.split("=")[0].trim(), l.split("=").slice(1).join("=").trim()])
  );
  return (map.CASHFREE_WEBHOOK_SECRET || map.CASHFREE_SECRET_KEY || "").trim();
}

async function run() {
  console.log("=== Phase 4: Cashfree Easy Split Webhook Security Smoke Test ===");

  const rawBody = JSON.stringify({
    type: "TEST_IGNORED_EVENT",
    data: { order: { order_id: "cf_es_smoke_1" } },
  });

  // 1. Tampered signature -> 400
  try {
    const badRes = await fetch(`${baseUrl}/api/cashfree-webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-timestamp": String(Date.now()),
        "x-webhook-signature": "tampered_sig==",
      },
      body: rawBody,
    });
    console.log(`[Check 1] Invalid signature -> HTTP ${badRes.status} (expected 400)`);

    const secret = loadWebhookSecret();
    if (secret) {
      // 2. Expired timestamp (> 5 min old) -> 400 even with valid signature
      const oldTs = String(Date.now() - 10 * 60 * 1000);
      const oldSig = crypto.createHmac("sha256", secret).update(`${oldTs}${rawBody}`).digest("base64");
      const replayRes = await fetch(`${baseUrl}/api/cashfree-webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-timestamp": oldTs,
          "x-webhook-signature": oldSig,
        },
        body: rawBody,
      });
      console.log(`[Check 2] Stale timestamp replay (10m old) -> HTTP ${replayRes.status} (expected 400)`);

      // 3. Valid signed unknown/test event -> 200 OK in < 500ms
      const freshTs = String(Date.now());
      const freshSig = crypto.createHmac("sha256", secret).update(`${freshTs}${rawBody}`).digest("base64");
      const t0 = Date.now();
      const okRes = await fetch(`${baseUrl}/api/cashfree-webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-timestamp": freshTs,
          "x-webhook-signature": freshSig,
        },
        body: rawBody,
      });
      const elapsed = Date.now() - t0;
      console.log(`[Check 3] Valid signed webhook -> HTTP ${okRes.status} in ${elapsed}ms:`, await okRes.json());
    } else {
      console.log("[Info] No local Cashfree secret found; skipping signed checks.");
    }
  } catch (err) {
    console.log(`[Info] Local server not reachable at ${baseUrl} (${err.message}). Run npx tsx --test tests/easy-split-phase4.test.ts.`);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
