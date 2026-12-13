import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

export type CustomerTokenScope = "portal" | "action";

export const CUSTOMER_SESSION_COOKIE = "ck_cust_session";
const DEFAULT_TTL_SECONDS = 24 * 60 * 60; // 24 hours

interface CustomerTokenPayload {
  cid: string;
  scope: CustomerTokenScope;
  exp: number;
}

function getCandidateSigningSecrets(): string[] {
  const candidates = [
    process.env.CUSTOMER_TOKEN_SECRET?.trim(),
    process.env.NXT_CONFIG_SECRET?.trim(),
    process.env.CASHFREE_SECRET_KEY?.trim(),
    process.env.RAZORPAY_KEY_SECRET?.trim(),
    process.env.FIREBASE_PRIVATE_KEY?.trim(),
  ].filter((s): s is string => Boolean(s));
  return Array.from(new Set(candidates));
}

function getPrimarySigningSecret(): string {
  const secrets = getCandidateSigningSecrets();
  if (secrets.length === 0) {
    throw new Error("Server signing secret (NXT_CONFIG_SECRET) is not configured.");
  }
  return secrets[0];
}

function computeHmac(payloadB64: string, secret: string): Buffer {
  return crypto
    .createHmac("sha256", crypto.createHash("sha256").update(`ck-cust:${secret}`, "utf8").digest())
    .update(payloadB64, "utf8")
    .digest();
}

/**
 * Mints a compact, stateless HMAC-SHA256 token scoped to a single `customerDocId`.
 * Verification runs in O(1) time without Firestore lookups.
 */
export function signCustomerToken(
  customerDocId: string,
  scope: CustomerTokenScope = "portal",
  ttlSeconds = DEFAULT_TTL_SECONDS,
  nowMs = Date.now()
): string {
  const cid = customerDocId.trim();
  if (!cid) {
    throw new Error("customerDocId is required to sign a customer token.");
  }
  const payload: CustomerTokenPayload = {
    cid,
    scope,
    exp: Math.floor(nowMs / 1000) + Math.max(60, Math.floor(ttlSeconds)),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const macB64 = computeHmac(payloadB64, getPrimarySigningSecret()).toString("base64url");
  return `v1.${payloadB64}.${macB64}`;
}

/**
 * Verifies a customer token signature, expiration, optional expected `customerDocId`,
 * and allowed scopes using constant-time comparison (`crypto.timingSafeEqual`).
 */
export function verifyCustomerToken(
  token: string | undefined | null,
  expectedCustomerDocId?: string,
  allowedScopes: CustomerTokenScope[] = ["portal", "action"],
  nowMs = Date.now()
): { customerDocId: string; scope: CustomerTokenScope; exp: number } | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;

  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, "base64url");
  } catch {
    return null;
  }

  const secrets = getCandidateSigningSecrets();
  if (secrets.length === 0) return null;

  let signatureValid = false;
  for (const sec of secrets) {
    const expectedSig = computeHmac(payloadB64, sec);
    if (
      providedSig.length === expectedSig.length &&
      crypto.timingSafeEqual(providedSig, expectedSig)
    ) {
      signatureValid = true;
      break;
    }
  }
  if (!signatureValid) return null;

  let parsed: CustomerTokenPayload;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  const cid = String(parsed?.cid || "").trim();
  const scope = parsed?.scope;
  const exp = Number(parsed?.exp || 0);

  if (!cid || (scope !== "portal" && scope !== "action") || !Number.isFinite(exp)) {
    return null;
  }
  if (!allowedScopes.includes(scope)) return null;
  if (exp <= Math.floor(nowMs / 1000)) return null;
  if (expectedCustomerDocId && cid !== expectedCustomerDocId.trim()) return null;

  return { customerDocId: cid, scope, exp };
}

/**
 * Returns true only for opaque, high-entropy Firestore random document IDs
 * (16+ alphanumeric/URL-safe characters containing non-digits). Sequential numeric
 * or short customer codes like `69`, `1055`, or `cust_12` return false and must
 * be verified via `/api/customer/lookup`.
 */
export function isHighEntropyDocId(id: string): boolean {
  const trimmed = (id || "").trim();
  if (trimmed.length < 16 || trimmed.length > 128) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) return false;
  if (/^\d+$/.test(trimmed)) return false;
  return true;
}

export function extractCustomerToken(req: NextRequest, bodyToken?: unknown): string {
  if (typeof bodyToken === "string" && bodyToken.trim()) {
    return bodyToken.trim();
  }
  const headerToken = req.headers.get("x-customer-token")?.trim();
  if (headerToken) return headerToken;

  const queryToken = req.nextUrl.searchParams.get("token")?.trim();
  if (queryToken) return queryToken;

  return req.cookies.get(CUSTOMER_SESSION_COOKIE)?.value?.trim() || "";
}

export function attachCustomerSessionCookie(res: NextResponse, token: string): NextResponse {
  res.cookies.set(CUSTOMER_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: DEFAULT_TTL_SECONDS,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
