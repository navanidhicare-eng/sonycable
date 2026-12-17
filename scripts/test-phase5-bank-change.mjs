/**
 * Standalone Phase 5 Verification Script (Locked 2-Step Vendor Bank Change)
 *
 * Usage:
 *   node scripts/test-phase5-bank-change.mjs
 *   $env:OPERATOR_TOKEN="<token>"; $env:SUPER_ADMIN_TOKEN="<admin_token>"; node scripts/test-phase5-bank-change.mjs
 */

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:9002";
const operatorToken = process.env.OPERATOR_TOKEN || "";
const superAdminToken = process.env.SUPER_ADMIN_TOKEN || "";

async function run() {
  console.log("=== Phase 5: Locked 2-Step Bank Change Smoke Test ===");

  try {
    // 1. Unauthenticated /api/request-bank-change must fail 401
    const unauthReq = await fetch(`${baseUrl}/api/request-bank-change`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountNumber: "123456789012",
        accountHolder: "Test Operator",
        ifsc: "UBIN0000123",
      }),
    });
    console.log(`[Check 1] Unauthenticated POST /api/request-bank-change -> HTTP ${unauthReq.status} (expected 401)`);

    // 2. Unauthenticated /api/verify-bank-change-otp must fail 401
    const unauthOtp = await fetch(`${baseUrl}/api/verify-bank-change-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: "fake", otp: "123456" }),
    });
    console.log(`[Check 2] Unauthenticated POST /api/verify-bank-change-otp -> HTTP ${unauthOtp.status} (expected 401)`);

    // 3. Unauthenticated /api/admin/approve-bank-change must fail 401
    const unauthApprove = await fetch(`${baseUrl}/api/admin/approve-bank-change`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: "fake", action: "APPROVE" }),
    });
    console.log(`[Check 3] Unauthenticated POST /api/admin/approve-bank-change -> HTTP ${unauthApprove.status} (expected 401)`);
  } catch (err) {
    console.log(`[Info] Local server not reachable at ${baseUrl} (${err.message}).`);
    console.log("Run `npx tsx --test tests/easy-split-phase5.test.ts` for offline unit checks.");
    return;
  }

  if (operatorToken) {
    // 4. Operator attempting to approve their own bank change must be rejected (403)
    const selfApprove = await fetch(`${baseUrl}/api/admin/approve-bank-change`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorToken}`,
      },
      body: JSON.stringify({ requestId: "fake", action: "APPROVE" }),
    });
    console.log(`[Check 4] Operator POST /api/admin/approve-bank-change -> HTTP ${selfApprove.status} (expected 403)`);

    // 5. Operator attempting simultaneous phone change must fail (400)
    const phoneSpoof = await fetch(`${baseUrl}/api/request-bank-change`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorToken}`,
      },
      body: JSON.stringify({
        accountNumber: "123456789012",
        accountHolder: "Test Operator",
        ifsc: "UBIN0000123",
        phone: "9999999999",
      }),
    });
    console.log(`[Check 5] Operator combined phone+bank change -> HTTP ${phoneSpoof.status} (expected 400)`);
  }

  if (superAdminToken) {
    const listRes = await fetch(`${baseUrl}/api/admin/approve-bank-change`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    console.log(`[Check 6] SuperAdmin GET /api/admin/approve-bank-change -> HTTP ${listRes.status}:`, await listRes.json());
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
