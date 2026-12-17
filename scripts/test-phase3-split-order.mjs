/**
 * Standalone Phase 3 Verification Script (Split Order Creation & Pending Poller)
 *
 * Usage:
 *   $env:CUSTOMER_DOC_ID="<docId>"; $env:CUSTOMER_TOKEN="<token>"; $env:SUPER_ADMIN_TOKEN="<admin_token>"; node scripts/test-phase3-split-order.mjs
 */

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:9002";
const customerDocId = process.env.CUSTOMER_DOC_ID || "";
const customerToken = process.env.CUSTOMER_TOKEN || "";
const superAdminToken = process.env.SUPER_ADMIN_TOKEN || "";

async function run() {
  console.log("=== Phase 3: Split Order Creation & Reconciler Smoke Test ===");

  try {
    // 1. Sequential guessable ID without token must fail 401
    const unauth = await fetch(`${baseUrl}/api/create-bill-order`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: "69", amount: 300 }),
    });
    console.log(`[Check 1] Unauthenticated /api/create-bill-order?customerId=69 -> HTTP ${unauth.status} (expected 401)`);

    // 2. Unauthenticated poller must fail 401
    const unauthPoll = await fetch(`${baseUrl}/api/payments/reconcile-pending`, {
      method: "POST",
    });
    console.log(`[Check 2] Unauthenticated /api/payments/reconcile-pending -> HTTP ${unauthPoll.status} (expected 401)`);
  } catch (err) {
    console.log(`[Info] Local server not reachable at ${baseUrl} (${err.message}).`);
    console.log("Run `npx tsx --test tests/easy-split-phase3.test.ts` for offline unit checks.");
    return;
  }

  if (customerDocId && customerToken) {
    const orderRes = await fetch(`${baseUrl}/api/create-bill-order`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-customer-token": customerToken,
      },
      body: JSON.stringify({
        customerId: customerDocId,
        amount: 300,
        // Deliberately try spoofing client-side split/commission -> backend must ignore
        vendor_id: "evil_vendor",
        commission: 0,
        operatorShare: 300,
      }),
    });
    console.log(`[Check 3] Authenticated /api/create-bill-order -> HTTP ${orderRes.status}:`, await orderRes.json());
  }

  if (superAdminToken) {
    const pollRes = await fetch(`${baseUrl}/api/payments/reconcile-pending`, {
      method: "POST",
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    console.log(`[Check 4] SuperAdmin /api/payments/reconcile-pending -> HTTP ${pollRes.status}:`, await pollRes.json());
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
