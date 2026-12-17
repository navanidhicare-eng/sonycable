/**
 * Standalone Phase 1 Verification Script (Easy Split Vendor Onboarding)
 *
 * Usage:
 *   1. Offline security & validation check:
 *      node scripts/test-phase1-onboard-vendor.mjs
 *
 *   2. Live local API check (with `npm run dev:local` running and a valid Firebase Admin ID token):
 *      $env:FIREBASE_ID_TOKEN="<your_token>"; node scripts/test-phase1-onboard-vendor.mjs
 */

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:9002";
const idToken = process.env.FIREBASE_ID_TOKEN || "";

async function run() {
  console.log("=== Phase 1: Cashfree Easy Split Vendor Onboarding Smoke Test ===");

  // 1. Unauthenticated access must fail with 401
  try {
    const unauthRes = await fetch(`${baseUrl}/api/onboard-vendor`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    console.log(`[Check 1] Unauthenticated POST /api/onboard-vendor -> HTTP ${unauthRes.status} (expected 401)`);
  } catch (err) {
    console.log(`[Info] Local server not reachable at ${baseUrl} (${err.message}).`);
    console.log("Run `npx tsx --test tests/easy-split-phase1.test.ts` for offline unit checks or start `npm run dev:local`.");
    return;
  }

  if (!idToken) {
    console.log("[Info] Set FIREBASE_ID_TOKEN env var to run authenticated Sandbox onboarding check.");
    return;
  }

  // 2. Bad PAN / IFSC payload must fail with 400
  const badRes = await fetch(`${baseUrl}/api/onboard-vendor`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      name: "Test Cable Network",
      email: "test@example.com",
      phone: "9876543210",
      accountNumber: "12345",
      accountHolder: "Test Owner",
      ifsc: "BADIFSC",
      pan: "BADPAN",
    }),
  });
  console.log(`[Check 2] Invalid PAN/IFSC/Account -> HTTP ${badRes.status} (expected 400):`, await badRes.json());

  // 3. Read current onboarding status
  const statusRes = await fetch(`${baseUrl}/api/onboard-vendor?sync=true`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  console.log(`[Check 3] GET /api/onboard-vendor?sync=true -> HTTP ${statusRes.status}:`, await statusRes.json());
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
