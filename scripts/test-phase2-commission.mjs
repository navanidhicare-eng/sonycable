/**
 * Standalone Phase 2 Verification Script (Super-Admin Commission Controls)
 *
 * Usage:
 *   $env:SUPER_ADMIN_TOKEN="<superadmin_id_token>"; $env:ADMIN_TOKEN="<regular_admin_token>"; node scripts/test-phase2-commission.mjs
 */

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:9002";
const superAdminToken = process.env.SUPER_ADMIN_TOKEN || "";
const adminToken = process.env.ADMIN_TOKEN || "";

async function run() {
  console.log("=== Phase 2: Super-Admin Commission Controls Smoke Test ===");

  try {
    const unauth = await fetch(`${baseUrl}/api/admin/commission`);
    console.log(`[Check 1] Unauthenticated GET /api/admin/commission -> HTTP ${unauth.status} (expected 401)`);
  } catch (err) {
    console.log(`[Info] Local server not reachable at ${baseUrl} (${err.message}). Run npx tsx --test tests/easy-split-phase2.test.ts for unit tests.`);
    return;
  }

  if (adminToken) {
    const regAdminRes = await fetch(`${baseUrl}/api/admin/commission`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ scope: "global", feeType: "FLAT", feeValue: 5 }),
    });
    console.log(`[Check 2] Regular Admin PUT /api/admin/commission -> HTTP ${regAdminRes.status} (expected 403)`);
  }

  if (!superAdminToken) {
    console.log("[Info] Set SUPER_ADMIN_TOKEN env var to verify authenticated global & operator overrides.");
    return;
  }

  const getRes = await fetch(`${baseUrl}/api/admin/commission`, {
    headers: { Authorization: `Bearer ${superAdminToken}` },
  });
  console.log(`[Check 3] SuperAdmin GET /api/admin/commission -> HTTP ${getRes.status}:`, await getRes.json());
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
