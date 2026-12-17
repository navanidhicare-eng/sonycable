/**
 * Standalone Smoke Check for Operator Settlements & Money Clarity API
 *
 * Usage:
 *   node scripts/test-settlements.mjs
 *   $env:OPERATOR_TOKEN="<token>"; node scripts/test-settlements.mjs
 */

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:9002";
const operatorToken = process.env.OPERATOR_TOKEN || "";

async function run() {
  console.log("=== Operator Settlements & Payout Clarity Smoke Test ===");

  try {
    const unauth = await fetch(`${baseUrl}/api/operator/settlements`);
    console.log(`[Check 1] Unauthenticated GET /api/operator/settlements -> HTTP ${unauth.status} (expected 401)`);
  } catch (err) {
    console.log(`[Info] Local server not reachable at ${baseUrl} (${err.message}). Run npx tsx --test tests/easy-split-settlements.test.ts.`);
    return;
  }

  if (operatorToken) {
    const res = await fetch(`${baseUrl}/api/operator/settlements?sync=true`, {
      headers: { Authorization: `Bearer ${operatorToken}` },
    });
    console.log(`[Check 2] Authenticated GET /api/operator/settlements?sync=true -> HTTP ${res.status}:`, await res.json());
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
