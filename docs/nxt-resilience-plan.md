# NXT Digital Resilience & Zero-Breakage Implementation Plan

> **Purpose:** Protect CableKhata billing, customer self-recharge, and operator NXT wallet transactions against NXT Digital portal changes, concurrent cart collisions, network timeouts, and single-IP blocking—without losing customer payments or double-charging operator wallets.

---

## Current Integration Surface
- **Server NXT Client:** `src/lib/nxt/server-client.ts` (`nxtServerLogin`, `nxtServerRechargeStb`, `nxtServerRetrackStb`, `parseNxtChunkedJson`)
- **Web Proxy Route:** `src/app/api/nxt-proxy/route.ts`
- **Customer Self-Recharge Fulfillment:** `src/lib/payments/self-recharge.ts` (`executeSelfRechargeFulfillment`, `pending_nxt_activations`, `nxt_logs`)
- **SuperAdmin Monitor:** `src/app/dashboard/logs/page.tsx` & `src/components/SuperAdminLogMonitor.tsx`
- **Flutter Operator Client:** `flutter_operator_app/lib/services/nxt_digital_service.dart`

---

## Phase 1: Configurable Base URL & Session Cookie Caching
**Problem Prevented:** Instant recovery if NXTDigital rotates its portal domain (e.g., `lcoportalnew6` -> `lcoportalnew7`), plus ~80% fewer `/login` hits from the server IP.

1. **Centralize Portal Base URL:**
   - Replace hardcoded `https://lcoportalnew6.nxtdigital.in` in `src/lib/nxt/server-client.ts` and `src/app/api/nxt-proxy/route.ts` with `getNxtBaseUrl()` reading `process.env.NXT_PORTAL_BASE_URL` (with safe HTTPS validation and fallback `https://lcoportalnew6.nxtdigital.in`).
   - Optionally expose `nxtBaseUrl` via `app_config` in Firestore so the Flutter app can switch target domains cleanly without forcing an immediate APK rebuild.
2. **Per-Tenant Encrypted Session Reuse:**
   - Cache active NXT session cookies briefly per `adminId` (e.g., 15 minutes in memory / encrypted `tenant_nxt_configs.cachedCookie`) keyed by a hash of `username`.
   - Wrap NXT requests with automatic 1-time re-login on `401`/`403` or session-expired JSON/HTML responses.
3. **Verify:** Unit tests for `getNxtBaseUrl()` validation and 401 re-login retry logic.

---

## Phase 2: Per-Operator NXT Cart Lock (Stop Concurrent Collisions)
**Problem Prevented:** NXTDigital stores **one shared cart** (`/lco/v1/cart`) per LCO portal login. If two customers of the same operator pay simultaneously, concurrent `DELETE /cart` + `POST /cart` + `POST /cart/checkout` calls can overwrite or fail each other.

1. **Firestore Lease Lock (`tenant_nxt_locks/{adminId}`):**
   - Implement a lightweight transactional lease (`acquireNxtCartLock(adminId, holderId, leaseMs = 60_000)` and `releaseNxtCartLock(adminId, holderId)`) using `adminDb.runTransaction`.
   - Before clearing cart and checking out in `executeSelfRechargeFulfillment`, wait/poll up to a bounded window (e.g. 3 attempts with jittered backoff) if another recharge for the same `adminId` holds the lock.
   - Always release the lock in `finally {}`, and treat expired leases (`expiresAt < now`) as recoverable so crashed requests never deadlock an operator.
2. **Firestore Security Rule:**
   - Lock `tenant_nxt_locks/{adminId}` to server Admin SDK only (`allow read, write: if false;` in `firestore.rules`).
3. **Verify:** Concurrent unit/integration simulation verifying two parallel fulfillments serialize cleanly without clearing each other's cart.

---

## Phase 3: Post-Timeout Expiry Reconciliation (Stop Wallet Mismatches)
**Problem Prevented:** Network drops or timeouts during `/lco/v1/cart/checkout` after NXT already deducted wallet money and renewed the box.

1. **Snapshot Pre-Checkout Box State:**
   - In `nxtServerRechargeStb`, parse and record the initial device/expiry metadata returned by `/lco/v1/hardware/getdevicedetails` (or subscriber details) before adding to cart.
2. **Verify On Ambiguous Failure / Timeout:**
   - If `checkout` throws an abort/timeout error or returns empty/unparseable output:
     - Wait 2–3 seconds, re-login if needed, and query `/lco/v1/hardware/getdevicedetails?customerno=<stb>` (or check active plan/expiry endpoint).
     - Compare the new expiry/status against the pre-checkout snapshot.
     - **If NXT expiry advanced:** Return `isSuccess: true` with `reconciledAfterTimeout: true`, log a `warn` audit entry in `system_logs` / `nxt_logs`, and mark the payment as `nxtFulfillmentStatus = "completed"`.
     - **If NXT expiry did NOT change:** Keep `nxtFulfillmentStatus = "pending_nxt"` in `pending_nxt_activations` for safe retry.
3. **Verify:** Mocked fetch tests covering timeout + advanced expiry (auto-reconciled) vs timeout + unchanged expiry (queued in `pending_nxt_activations`).

---

## Phase 4: 1-Click Retry Queue & Canary Health Monitor
**Problem Prevented:** Silent NXT portal changes (HTML/CAPTCHA/schema shifts) and manual rework for pending activations caused by temporary low NXT wallet balance or portal downtime.

1. **1-Click Safe Replay (`POST /api/nxt/retry-pending`):**
   - Authenticated for the owning `Admin` / `SuperAdmin`.
   - Reads the `pending_nxt_activations/{docId}` entry, checks idempotency (`status !== "resolved"`), acquires the Phase 2 `tenant_nxt_locks/{adminId}` lock, invokes `executeSelfRechargeFulfillment`, and updates both `pending_nxt_activations` and `payments/{paymentDocId}`.
   - Add a **Retry NXT** action button in `src/components/SuperAdminLogMonitor.tsx` (`Pending NXT Queue` tab) and on the Operator Dashboard.
2. **NXT Portal Health Canary & CAPTCHA Guard:**
   - Add an authenticated health check endpoint (`POST /api/nxt/health`) or scheduled canary that checks NXT reachability + expected JSON response keys.
   - If NXT returns an HTML challenge / CAPTCHA / OTP prompt or unexpected JSON structure:
     - Log a `critical` event in `system_logs` (`category: "nxt"`).
     - Immediately stop automated retries for that cycle (never attempt to bypass CAPTCHA/2FA) and leave activations safely in `pending_nxt_activations`.

---

## Phase 5: Mobile TLS Compatibility & Long-Term Partner Transition
1. **Old Android Device Compatibility (Android 7–9 fallback if needed):**
   - Keep strict TLS verification in `flutter_operator_app/lib/services/nxt_http_client_io.dart` (`IOClient(HttpClient())`).
   - If field operators on Android 7–9 encounter `GlobalSign Root R46` untrusted root errors, bundle only the official public `GlobalSign Root R46` certificate in `android/app/src/main/res/raw/` and reference it alongside `@certificates src="system"` in `network_security_config.xml` (maintaining full certificate verification).
2. **Official Partner API Migration Path:**
   - Abstract `nxtServerRechargeStb` / `nxtServerRetrackStb` behind an internal `NxtFulfillmentAdapter` interface so switching from portal endpoints to official NXTDigital Partner API endpoints (`techhelpdesk@nxtdigital.in` / `1800 210 0300`) requires changing only one adapter module without touching `self-recharge.ts` or checkout UI.

---

## Recommended Rollout Order
1. **Phase 1 + Phase 2** (`NXT_PORTAL_BASE_URL` + per-operator cart lock) -> Lowest risk, stops concurrent collisions immediately.
2. **Phase 3** (Post-timeout reconciliation) -> Prevents false failures and duplicate wallet charges.
3. **Phase 4** (1-Click Retry + Canary alert) -> Instant recovery & visibility inside `/dashboard/logs`.
4. **Phase 5** (Partner API adapter & Android 7–9 CA pin if observed) -> Long-term production hardening.
