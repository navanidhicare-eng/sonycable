import assert from "node:assert/strict";
import test from "node:test";
import {
  canAcquireOperatorLease,
  classifyNxtFailure,
  computePacingDelayMs,
  computeRetryBackoffMs,
  decideNextQueueState,
  MAX_QUEUE_RETRIES,
} from "../src/lib/nxt/queue-worker";
import { nxtServerRechargeStb } from "../src/lib/nxt/server-client";

test("classifyNxtFailure separates permanent deterministic failures from transient glitches", () => {
  assert.equal(
    classifyNxtFailure("NXT Recharge Failed: Not enough credit balance", "errorcode 1000"),
    "permanent"
  );
  assert.equal(classifyNxtFailure("Box not found or not mapped on NXT (12345)."), "permanent");
  assert.equal(classifyNxtFailure("Basepack already exist with this customer"), "permanent");
  assert.equal(classifyNxtFailure("NXT Digital login failed."), "permanent");
  assert.equal(classifyNxtFailure("Cross-tenant package mismatch."), "permanent");

  assert.equal(classifyNxtFailure("TimeoutException after 10s"), "transient");
  assert.equal(classifyNxtFailure("NXT cart contains another box's pending items."), "transient");
  assert.equal(classifyNxtFailure("Failed to add packs to NXT cart (502)."), "transient");
});

test("computePacingDelayMs adds 0ms for normal single payments and 5-12s only during rapid bursts", () => {
  const now = 1_797_600_000_000;
  // First ever recharge -> 0ms
  assert.equal(computePacingDelayMs(0, now), 0);
  // > 12s elapsed -> 0ms
  assert.equal(computePacingDelayMs(now - 15_000, now, () => 0.99), 0);
  // Simultaneous burst (0ms elapsed): min=5000, max=12000
  assert.equal(computePacingDelayMs(now, now, () => 0), 5000);
  assert.equal(computePacingDelayMs(now, now, () => 0.9999), 12000);
  // 3s elapsed against 8.5s target (~0.5) -> remaining 5.5s
  const delay = computePacingDelayMs(now - 3_000, now, () => 0.5);
  assert.ok(delay >= 5_000 && delay <= 6_000, `Expected 5-6s remaining, got ${delay}`);
});

test("decideNextQueueState enforces 3-strike backoff for transient errors & immediate stop for permanent", () => {
  const now = 1_797_600_000_000;

  // Permanent failure stops on first strike
  const perm = decideNextQueueState({
    currentRetryCount: 0,
    message: "Not enough credit balance",
    nowMs: now,
  });
  assert.equal(perm.classification, "permanent");
  assert.equal(perm.nextStatus, "manual_action_needed");
  assert.equal(perm.retryCount, 1);

  // Transient strike 1 -> retry_wait + 30-45s backoff
  const t1 = decideNextQueueState({
    currentRetryCount: 0,
    message: "Connection timeout",
    nowMs: now,
    randomFn: () => 0,
  });
  assert.equal(t1.classification, "transient");
  assert.equal(t1.nextStatus, "retry_wait");
  assert.equal(t1.retryCount, 1);
  assert.equal(t1.nextRunAtMs, now + 30_000);

  // Transient strike 2 -> retry_wait + 120-150s backoff
  const t2 = decideNextQueueState({
    currentRetryCount: 1,
    message: "Failed to add packs to NXT cart (503).",
    nowMs: now,
    randomFn: () => 0,
  });
  assert.equal(t2.nextStatus, "retry_wait");
  assert.equal(t2.retryCount, 2);
  assert.equal(t2.nextRunAtMs, now + 120_000);

  // Transient strike 3 -> manual_action_needed
  const t3 = decideNextQueueState({
    currentRetryCount: MAX_QUEUE_RETRIES - 1,
    message: "Connection timeout",
    nowMs: now,
  });
  assert.equal(t3.nextStatus, "manual_action_needed");
  assert.equal(t3.retryCount, MAX_QUEUE_RETRIES);
});

test("computeRetryBackoffMs respects bounds", () => {
  assert.equal(computeRetryBackoffMs(1, () => 0), 30_000);
  assert.equal(computeRetryBackoffMs(1, () => 0.9999), 44_998);
  assert.equal(computeRetryBackoffMs(2, () => 0), 120_000);
  assert.equal(computeRetryBackoffMs(2, () => 0.9999), 149_997);
});

test("canAcquireOperatorLease blocks active leaders and auto-recovers expired dead leases", () => {
  const now = 1_797_600_000_000;
  assert.equal(canAcquireOperatorLease(null, now), true);
  assert.equal(canAcquireOperatorLease({ lockedUntilMs: 0 }, now), true);
  assert.equal(canAcquireOperatorLease({ lockedUntilMs: now - 1 }, now), true);
  assert.equal(canAcquireOperatorLease({ lockedUntilMs: now }, now), true);
  assert.equal(canAcquireOperatorLease({ lockedUntilMs: now + 20_000 }, now), false);
});

test("nxtServerRechargeStb skips login & CAN lookup on cache hit, and auto-recovers expired cookie", async () => {
  const originalFetch = globalThis.fetch;
  const calledPaths: string[] = [];
  let cartDeleteAttempt = 0;

  try {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const pathname = new URL(url).pathname;
      calledPaths.push(pathname);

      if (pathname.includes("/login")) {
        return new Response(JSON.stringify({ frcode: "OP01" }), {
          status: 200,
          headers: { "set-cookie": "PHPSESSID=fresh_sess_999; path=/" },
        });
      }
      if (pathname === "/lco/v1/cart" && cartDeleteAttempt === 0) {
        cartDeleteAttempt++;
        // Simulate expired cached cookie on first DELETE attempt
        return new Response("Unauthorized", { status: 401 });
      }
      if (pathname === "/lco/v1/hardware/getdevicedetails") {
        return new Response(JSON.stringify({ customercan: "2000555111" }), { status: 200 });
      }
      if (pathname === "/lco/v1/cart") {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (pathname === "/lco/v1/cart/checkout") {
        return new Response(
          '{"result":{"success":true,"activationid":"act_777","validity":"2027-02-01","planprice":"300"}}/r/nnull',
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    // Case 1: Valid cachedCookie + cachedCan -> zero login & zero getdevicedetails calls
    cartDeleteAttempt = 1; // skip 401 simulation for case 1
    calledPaths.length = 0;
    const fastRes = await nxtServerRechargeStb({
      username: "OP01",
      password: "secret",
      stbOrVcNumber: "100539265058708",
      planIds: ["52204355"],
      cachedCookie: "PHPSESSID=cached_abc",
      cachedCan: "2000555111",
    });
    assert.equal(fastRes.isSuccess, true);
    assert.equal(fastRes.sessionCookie, "PHPSESSID=cached_abc");
    assert.equal(fastRes.customerCan, "2000555111");
    assert.deepEqual(calledPaths, [
      "/lco/v1/cart",
      "/lco/v1/cart",
      "/lco/v1/cart",
      "/lco/v1/cart/checkout",
    ]);

    // Case 2: Expired cachedCookie triggers 401 -> transparently re-logs in & completes recharge!
    cartDeleteAttempt = 0;
    calledPaths.length = 0;
    const recoveredRes = await nxtServerRechargeStb({
      username: "OP01",
      password: "secret",
      stbOrVcNumber: "100539265058708",
      planIds: ["52204355"],
      cachedCookie: "PHPSESSID=expired_old",
      cachedCan: "2000555111",
    });
    assert.equal(recoveredRes.isSuccess, true);
    assert.equal(recoveredRes.sessionCookie, "PHPSESSID=fresh_sess_999");
    assert.ok(calledPaths.includes("/lco/v1/subuser/login"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("nxtServerRechargeStb catches foreign cart items cleanly before checkout", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const pathname = new URL(url).pathname;
      const method = (init?.method || "GET").toUpperCase();
      if (pathname === "/lco/v1/cart" && method === "DELETE") {
        return new Response("{}", { status: 200 });
      }
      if (pathname === "/lco/v1/cart" && method === "GET") {
        return new Response(JSON.stringify([{ enteredid: "OTHER_BOX_999" }]), { status: 200 });
      }
      throw new Error(`Unexpected call ${method} ${pathname}`);
    }) as typeof fetch;

    const res = await nxtServerRechargeStb({
      username: "OP01",
      password: "secret",
      stbOrVcNumber: "100539265058708",
      planIds: ["52204355"],
      cachedCookie: "PHPSESSID=ok",
      cachedCan: "2000555111",
    });
    assert.equal(res.isSuccess, false);
    assert.equal(res.error, "Foreign cart items");
    assert.equal(classifyNxtFailure(res.message, res.error), "transient");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("nxtServerRechargeStb guards against invalid empty inputs without network calls", async () => {
  const res = await nxtServerRechargeStb({
    username: "OP01",
    password: "secret",
    stbOrVcNumber: "  ",
    planIds: [],
  });
  assert.equal(res.isSuccess, false);
  assert.equal(res.error, "Invalid parameters");
  assert.equal(classifyNxtFailure(res.message, res.error), "permanent");
});
