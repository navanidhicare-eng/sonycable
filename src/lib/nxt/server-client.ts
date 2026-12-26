const NXT_BASE_URL = "https://lcoportalnew6.nxtdigital.in";

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  Referer: `${NXT_BASE_URL}/`,
  Origin: NXT_BASE_URL,
};

export interface NxtServerRechargeResult {
  isSuccess: boolean;
  message: string;
  validity?: string;
  customerCan?: string;
  activationIds: string[];
  totalPlanPrice: number;
  error?: string;
  sessionCookie?: string;
}

export interface NxtServerRetrackResult {
  isSuccess: boolean;
  message: string;
  transactionId?: string;
  error?: string;
}

/**
 * Parses NXT checkout's chunked JSON response (e.g. `{...}/ r/ n{...}/ r/ nnull`).
 */
export function parseNxtChunkedJson(raw: string): Array<Record<string, any>> {
  const objects: Array<Record<string, any>> = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0 && start !== -1) {
        const slice = raw.substring(start, i + 1);
        try {
          const parsed = JSON.parse(slice);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            objects.push(parsed as Record<string, any>);
          }
        } catch {
          // ignore malformed chunk
        }
        start = -1;
      }
    }
  }
  return objects;
}

function extractLastPhpSessId(res: Response): string | null {
  const setCookies =
    typeof (res.headers as any).getSetCookie === "function"
      ? ((res.headers as any).getSetCookie() as string[])
      : [res.headers.get("set-cookie") || ""];
  const combined = setCookies.join(", ");
  const matches = [...combined.matchAll(/PHPSESSID=([^;, ]+)/g)];
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1]?.[1];
  return last ? `PHPSESSID=${last}` : null;
}

export async function nxtServerLogin(username: string, password: string): Promise<string> {
  const u = username.trim();
  const p = password.trim();
  const isSubuser = !u.endsWith(".01");
  const endpoint = isSubuser
    ? `/lco/v1/subuser/login?frcode=${encodeURIComponent(u)}&password=${encodeURIComponent(p)}&logintype=WEB`
    : `/lco/v1/login.php?frcode=${encodeURIComponent(u)}&password=${encodeURIComponent(p)}&logintype=WEB`;

  const res = await fetch(`${NXT_BASE_URL}${endpoint}`, {
    method: "GET",
    headers: BROWSER_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  const text = await res.text();
  let json: Record<string, any> = {};
  try {
    json = JSON.parse(text);
  } catch {
    // non-json
  }
  if (json.error) {
    throw new Error(String(json.error));
  }
  const cookie = extractLastPhpSessId(res);
  if (!cookie || !(json.frcode || json.lcosubuserid || json.lcoid)) {
    throw new Error("NXT Digital login failed.");
  }
  return cookie;
}

async function resolveCustomerCan(cleanId: string, cookie: string): Promise<{
  customerCan?: string;
  authExpired?: boolean;
  errorMessage?: string;
}> {
  const detRes = await fetch(
    `${NXT_BASE_URL}/lco/v1/hardware/getdevicedetails?customerno=${encodeURIComponent(cleanId)}`,
    {
      method: "GET",
      headers: { ...BROWSER_HEADERS, Cookie: cookie },
      signal: AbortSignal.timeout(12000),
    }
  );
  if (detRes.status === 401 || detRes.status === 403) {
    return { authExpired: true };
  }
  const detText = await detRes.text();
  let detJson: Record<string, any> = {};
  try {
    detJson = JSON.parse(detText);
  } catch {
    // Non-JSON HTML (often expired PHP session redirect)
    if (detText.toLowerCase().includes("login") || detText.includes("<html")) {
      return { authExpired: true };
    }
  }
  const errStr = String(detJson.error || "").toLowerCase();
  if (errStr.includes("unauth") || errStr.includes("session") || errStr.includes("login")) {
    return { authExpired: true };
  }
  const customerCan = detJson.customercan ? String(detJson.customercan).trim() : "";
  if (!customerCan || customerCan === "null") {
    return {
      errorMessage: detJson.error
        ? String(detJson.error)
        : `Box not found or not mapped on NXT (${cleanId}).`,
    };
  }
  return { customerCan };
}

export async function nxtServerRechargeStb(params: {
  username: string;
  password: string;
  stbOrVcNumber: string;
  planIds: string[];
  activationType?: "NEW" | "RENEW";
  cachedCookie?: string;
  cachedCan?: string;
}): Promise<NxtServerRechargeResult> {
  const cleanId = params.stbOrVcNumber.trim();
  const cleanPlans = params.planIds.map((p) => p.trim()).filter(Boolean);

  if (!cleanId || cleanPlans.length === 0) {
    return {
      isSuccess: false,
      message: "Missing STB number or linked NXT packs.",
      activationIds: [],
      totalPlanPrice: 0,
      error: "Invalid parameters",
    };
  }

  try {
    let cookie = (params.cachedCookie || "").trim();
    let usedCachedCookie = Boolean(cookie);
    if (!cookie) {
      cookie = await nxtServerLogin(params.username, params.password);
    }

    // 1. Resolve Customer CAN from STB/VC (reuse cachedCan when supplied)
    let customerCan = (params.cachedCan || "").trim();
    let usedCachedCan = Boolean(customerCan);

    if (!customerCan) {
      let canLookup = await resolveCustomerCan(cleanId, cookie);
      if (canLookup.authExpired && usedCachedCookie) {
        cookie = await nxtServerLogin(params.username, params.password);
        usedCachedCookie = false;
        canLookup = await resolveCustomerCan(cleanId, cookie);
      }
      if (!canLookup.customerCan) {
        return {
          isSuccess: false,
          message: canLookup.errorMessage || `Box not found or not mapped on NXT (${cleanId}).`,
          activationIds: [],
          totalPlanPrice: 0,
          error: canLookup.authExpired ? "Session expired" : "CAN not found",
          sessionCookie: cookie,
        };
      }
      customerCan = canLookup.customerCan;
    }

    // 2. Clear cart & verify no foreign STB items remain (also detects stale cachedCookie)
    try {
      const delRes = await fetch(`${NXT_BASE_URL}/lco/v1/cart`, {
        method: "DELETE",
        headers: { ...BROWSER_HEADERS, Cookie: cookie },
        signal: AbortSignal.timeout(10000),
      });
      if ((delRes.status === 401 || delRes.status === 403) && usedCachedCookie) {
        cookie = await nxtServerLogin(params.username, params.password);
        usedCachedCookie = false;
        if (usedCachedCan) {
          const freshCan = await resolveCustomerCan(cleanId, cookie);
          if (freshCan.customerCan) customerCan = freshCan.customerCan;
        }
        await fetch(`${NXT_BASE_URL}/lco/v1/cart`, {
          method: "DELETE",
          headers: { ...BROWSER_HEADERS, Cookie: cookie },
          signal: AbortSignal.timeout(10000),
        });
      }
      const preCartRes = await fetch(`${NXT_BASE_URL}/lco/v1/cart`, {
        method: "GET",
        headers: { ...BROWSER_HEADERS, Cookie: cookie },
        signal: AbortSignal.timeout(10000),
      });
      const preCartJson = await preCartRes.json().catch(() => null);
      if (Array.isArray(preCartJson)) {
        const foreign = preCartJson.some((item: any) => {
          const eid = String(item?.enteredid || "").trim();
          return eid && eid !== cleanId;
        });
        if (foreign) {
          return {
            isSuccess: false,
            message: "NXT cart contains another box's pending items.",
            customerCan,
            activationIds: [],
            totalPlanPrice: 0,
            error: "Foreign cart items",
            sessionCookie: cookie,
          };
        }
      }
    } catch {
      // non-fatal pre-check
    }

    let effectiveType: "NEW" | "RENEW" =
      params.activationType === "RENEW" ? "RENEW" : "NEW";
    let plansToSend = [...cleanPlans];

    // When renewing an active box, verify eligibility & CAN via /lco/v1/plan/subscriber first
    if (effectiveType === "RENEW") {
      const fetchRenewalPlanInfo = async (activeCookie: string) => {
        const url = `${NXT_BASE_URL}/lco/v1/plan/subscriber?activationtype=RENEWAL&type=RENEW&subscriberid=${encodeURIComponent(cleanId)}`;
        const res = await fetch(url, {
          method: "GET",
          headers: { ...BROWSER_HEADERS, Cookie: activeCookie },
          signal: AbortSignal.timeout(12000),
        });
        const text = await res.text();
        let json: Record<string, any> = {};
        try {
          json = JSON.parse(text);
        } catch {}
        return { status: res.status, json };
      };

      let renewCheck = await fetchRenewalPlanInfo(cookie);
      if (renewCheck.status === 401 || renewCheck.status === 403 || renewCheck.json.error) {
        if (usedCachedCookie) {
          cookie = await nxtServerLogin(params.username, params.password);
          usedCachedCookie = false;
          renewCheck = await fetchRenewalPlanInfo(cookie);
        }
      }

      const subCan = String(renewCheck.json?.subscriberid || "").trim();
      if (subCan) {
        customerCan = subCan;
        usedCachedCan = false;
      }

      const subStatus = String(renewCheck.json?.status || "").trim().toUpperCase();
      const planList = Array.isArray(renewCheck.json?.planlist)
        ? renewCheck.json.planlist
        : [];
      const nonRenewable = renewCheck.json?.nonrenewable === true;

      if (subStatus === "A" && (nonRenewable || planList.length === 0)) {
        return {
          isSuccess: false,
          message:
            "NXT Portal says this box is not yet eligible for Renewal (14 Days Left rule).",
          customerCan,
          activationIds: [],
          totalPlanPrice: 0,
          error: "Renewal locked on NXT Portal",
          sessionCookie: cookie,
        };
      }

      // If box actually expired on NXT even though Firestore had a future expiry, fall back to NEW
      if (subStatus && subStatus !== "A") {
        effectiveType = "NEW";
      } else if (subStatus === "A" && planList.length > 0) {
        const activePlanIds = Array.from(
          new Set(
            planList
              .map((p: any) => String(p?.planid || "").trim())
              .filter(Boolean)
          )
        ) as string[];
        if (activePlanIds.length > 0) {
          plansToSend = activePlanIds;
        }
      }
    }

    // 3. Add mapped packs to cart (if cachedCan/cachedCookie rejected, refresh once cleanly)
    const addToCart = async (activeCookie: string, activeCan: string) => {
      const formData = new FormData();
      plansToSend.forEach((pid, idx) => formData.append(`planlist[${idx}]`, pid));
      formData.append("customerid", activeCan);
      formData.append("type", effectiveType);
      formData.append("enteredid", cleanId);

      const res = await fetch(`${NXT_BASE_URL}/lco/v1/cart`, {
        method: "POST",
        headers: { ...BROWSER_HEADERS, Cookie: activeCookie },
        body: formData,
        signal: AbortSignal.timeout(15000),
      });
      const text = await res.text();
      return { status: res.status, text };
    };

    let cartAttempt = await addToCart(cookie, customerCan);
    if (cartAttempt.status >= 400 && (usedCachedCookie || usedCachedCan)) {
      if (usedCachedCookie || cartAttempt.status === 401 || cartAttempt.status === 403) {
        cookie = await nxtServerLogin(params.username, params.password);
        usedCachedCookie = false;
      }
      if (usedCachedCan) {
        const freshCan = await resolveCustomerCan(cleanId, cookie);
        if (freshCan.customerCan) {
          customerCan = freshCan.customerCan;
        }
      }
      cartAttempt = await addToCart(cookie, customerCan);
    }

    if (cartAttempt.status >= 400) {
      return {
        isSuccess: false,
        message: `Failed to add packs to NXT cart (${cartAttempt.status}).`,
        customerCan,
        activationIds: [],
        totalPlanPrice: 0,
        error: cartAttempt.text,
        sessionCookie: cookie,
      };
    }

    // 4. Checkout cart
    const checkoutRes = await fetch(`${NXT_BASE_URL}/lco/v1/cart/checkout`, {
      method: "POST",
      headers: { ...BROWSER_HEADERS, Cookie: cookie },
      signal: AbortSignal.timeout(45000),
    });
    const checkoutText = await checkoutRes.text();
    const chunks = parseNxtChunkedJson(checkoutText);

    const activationIds: string[] = [];
    const errors: string[] = [];
    let validity: string | undefined;
    let totalPlanPrice = 0;

    for (const chunk of chunks) {
      const resObj = chunk.result;
      if (resObj && typeof resObj === "object") {
        if (resObj.error) errors.push(String(resObj.error));
        else if (resObj.failed) errors.push(String(resObj.failed));
        else if (resObj.success != null) {
          if (resObj.activationid) activationIds.push(String(resObj.activationid));
          if (resObj.validity) validity = String(resObj.validity);
          const p = Number(resObj.planprice);
          if (Number.isFinite(p)) totalPlanPrice += p;
        }
      } else if (chunk.error) {
        errors.push(String(chunk.error));
      }
    }

    if (activationIds.length > 0 && errors.length === 0) {
      return {
        isSuccess: true,
        message: `NXT Recharge successful (${activationIds.length}/${cleanPlans.length} packs).`,
        validity,
        customerCan,
        activationIds,
        totalPlanPrice,
        sessionCookie: cookie,
      };
    }

    return {
      isSuccess: false,
      message: errors.join(" | ") || "NXT checkout did not confirm activation.",
      customerCan,
      activationIds,
      totalPlanPrice,
      error: errors.join(" | ") || checkoutText,
      sessionCookie: cookie,
    };
  } catch (err: any) {
    return {
      isSuccess: false,
      message: err?.message || "NXT Digital connection error.",
      activationIds: [],
      totalPlanPrice: 0,
      error: String(err?.message || err),
    };
  }
}

export async function nxtServerRetrackStb(params: {
  username: string;
  password: string;
  stbOrVcNumber: string;
}): Promise<NxtServerRetrackResult> {
  const cleanId = params.stbOrVcNumber.trim();
  if (!cleanId) {
    return { isSuccess: false, message: "STB/VC number is missing.", error: "Missing STB" };
  }
  try {
    const cookie = await nxtServerLogin(params.username, params.password);
    const formData = new FormData();
    formData.append("customerno", cleanId);

    const res = await fetch(`${NXT_BASE_URL}/lco/v1/hardware/retrack`, {
      method: "POST",
      headers: { ...BROWSER_HEADERS, Cookie: cookie },
      body: formData,
      signal: AbortSignal.timeout(12000),
    });
    const text = await res.text();
    let json: Record<string, any> = {};
    try {
      json = JSON.parse(text);
    } catch {
      // ignore
    }
    if (json.success || String(json.status || "").toUpperCase() === "SUCCESS") {
      return {
        isSuccess: true,
        message: "Signal refreshed! Keep your TV & Set-Top Box ON for 2 minutes.",
        transactionId: json.transactionid ? String(json.transactionid) : undefined,
      };
    }
    return {
      isSuccess: false,
      message: json.error ? String(json.error) : "Box refresh failed. Please contact helpline.",
      error: text,
    };
  } catch (err: any) {
    return {
      isSuccess: false,
      message: err?.message || "Failed to connect to NXT Digital.",
      error: String(err?.message || err),
    };
  }
}
