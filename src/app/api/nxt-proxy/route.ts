import { NextRequest, NextResponse } from "next/server";
import {
  buildCorsHeaders,
  validateNxtProxyEndpoint,
  verifyOperatorFirebaseToken,
} from "@/lib/server-auth";
import { logSystemEvent } from "@/lib/system-logger";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req),
  });
}

export async function POST(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);
  try {
    const authUser = await verifyOperatorFirebaseToken(req, ["Admin", "SuperAdmin", "Staff"]);
    if (!authUser) {
      await logSystemEvent({
        level: "warn",
        category: "security",
        source: "/api/nxt-proxy",
        message: "Blocked unauthenticated request to /api/nxt-proxy",
      });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }

    const { endpoint, method = "GET", headers = {}, body, isFormData = false } = await req.json();
    const safeEndpoint = validateNxtProxyEndpoint(endpoint);
    const allowedMethods = new Set(["GET", "POST", "DELETE"]);
    const normalizedMethod = String(method || "GET").toUpperCase();
    if (!allowedMethods.has(normalizedMethod)) {
      return NextResponse.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
    }

    const targetUrl = `https://lcoportalnew6.nxtdigital.in${safeEndpoint}`;

    const fetchHeaders: Record<string, string> = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      Referer: "https://lcoportalnew6.nxtdigital.in/",
      Origin: "https://lcoportalnew6.nxtdigital.in",
    };
    if (headers && typeof headers === "object") {
      if (headers.Cookie) fetchHeaders.Cookie = String(headers.Cookie);
      if (headers["Content-Type"]) fetchHeaders["Content-Type"] = String(headers["Content-Type"]);
      if (headers.Accept) fetchHeaders.Accept = String(headers.Accept);
    }

    let fetchBody: any = undefined;
    if (body && normalizedMethod === "POST") {
      if (isFormData) {
        const formData = new FormData();
        for (const [key, val] of Object.entries(body)) {
          formData.append(key, String(val));
        }
        fetchBody = formData;
      } else {
        fetchBody = JSON.stringify(body);
      }
    }

    const res = await fetch(targetUrl, {
      method: normalizedMethod,
      headers: fetchHeaders,
      body: fetchBody,
      signal: AbortSignal.timeout(45000),
    });

    const setCookies = res.headers.getSetCookie
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie") || ""];
    const text = await res.text();

    return NextResponse.json(
      {
        status: res.status,
        cookies: setCookies,
        body: text,
      },
      { headers: corsHeaders }
    );
  } catch (error: any) {
    const message = error?.message || "NXT proxy error.";
    const status = message.includes("Invalid NXT proxy endpoint") ? 400 : 500;
    await logSystemEvent({
      level: status === 400 ? "warn" : "error",
      category: status === 400 ? "security" : "nxt",
      source: "/api/nxt-proxy",
      message,
    });
    return NextResponse.json({ error: message }, { status, headers: corsHeaders });
  }
}
