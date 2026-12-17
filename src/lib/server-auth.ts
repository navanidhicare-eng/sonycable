import { NextRequest } from "next/server";
import { getDocWithIdToken } from "./firebase-rest-write";

export interface VerifiedFirebaseUser {
  uid: string;
  adminId: string;
  role: string;
  idToken: string;
}

export function getTokenProjectMismatchHint(req: NextRequest): string | null {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const parts = idToken.split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    const tokenAud = String(payload?.aud || "").trim();
    const serverProject = String(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "").trim();
    if (tokenAud && serverProject && tokenAud !== serverProject) {
      return `Firebase project mismatch: app token is for "${tokenAud}", but server is running "${serverProject}". Run Flutter with --dart-define=STAGING=true or Next.js with npm run dev:production.`;
    }
  } catch {
    // ignore malformed JWT diagnostics
  }
  return null;
}

/**
 * Verifies a Firebase Auth Bearer token and loads the user's profile from `users/{uid}`
 * using their own ID token (no Admin SDK required).
 */
export async function verifyOperatorFirebaseToken(
  req: NextRequest,
  allowedRoles: string[] = ["Admin", "SuperAdmin"]
): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "";
  if (!idToken || !apiKey) return null;

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!res.ok) {
    const hint = getTokenProjectMismatchHint(req);
    if (hint) console.warn(`[Auth 401] ${hint}`);
    return null;
  }
  const data = await res.json();
  const uid = data?.users?.[0]?.localId ? String(data.users[0].localId) : "";
  if (!uid) return null;

  const uData = await getDocWithIdToken({ collection: "users", docId: uid, idToken });
  if (!uData) {
    console.warn(`[Auth 401] users/${uid} profile not found.`);
    return null;
  }

  const role = String(uData.role || "").trim();
  if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    console.warn(`[Auth 403/401] uid=${uid} has role="${role}", allowed=[${allowedRoles.join(", ")}]`);
    return null;
  }

  return {
    uid,
    adminId: String(uData.adminId || uid),
    role,
    idToken,
  };
}

/**
 * Validates that a proxy target path is strictly a relative NXT Portal path
 * (e.g. `/lco/v1/cart`) and cannot smuggle an arbitrary host or scheme.
 */
export function validateNxtProxyEndpoint(rawEndpoint: unknown): string {
  const endpoint = String(rawEndpoint || "").trim();
  if (
    !endpoint.startsWith("/") ||
    endpoint.startsWith("//") ||
    endpoint.includes("@") ||
    endpoint.includes("://") ||
    endpoint.includes("..") ||
    endpoint.includes("\\") ||
    /[\s\r\n]/.test(endpoint) ||
    endpoint.length > 512
  ) {
    throw new Error("Invalid NXT proxy endpoint path.");
  }
  return endpoint;
}

/**
 * Resolves safe CORS headers for operator API routes (localhost + official web domains).
 */
export function buildCorsHeaders(req: NextRequest): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const isAllowed =
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
    /^https:\/\/([a-z0-9-]+\.)?(navanidhi\.org|web\.app|firebaseapp\.com)$/i.test(origin);

  return {
    "Access-Control-Allow-Origin": isAllowed ? origin : "https://cablekhata.navanidhi.org",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}
