import { NextRequest, NextResponse } from "next/server";
import { getBankChangeOtpSecret, hashOtp, verifyOtpHash } from "@/lib/auth/otp-crypto";
import {
  BankChangeStatus,
  canTransitionBankChangeStatus,
} from "@/lib/cashfree/bank-change-service";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";
import { logSystemEvent } from "@/lib/system-logger";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

function jsonCors(req: NextRequest, data: any, status = 200) {
  return NextResponse.json(data, { status, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req, ["Admin", "SuperAdmin"]);
    if (!auth) {
      return jsonCors(req, { error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const requestId = String(body?.requestId || "").trim();
    const otp = String(body?.otp || "").trim();

    if (!requestId || !/^\d{6}$/.test(otp)) {
      return jsonCors(req, { error: "Valid requestId and 6-digit OTP are required." }, 400);
    }

    const adminDb = getAdminDb();
    const reqRef = adminDb.collection("vendor_bank_change_requests").doc(requestId);
    const otpSecret = getBankChangeOtpSecret();

    const outcome = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(reqRef);
      if (!snap.exists) {
        return { ok: false as const, status: 404, error: "Bank change request not found." };
      }
      const data = snap.data() || {};
      if (String(data.adminId || "") !== auth.adminId) {
        return { ok: false as const, status: 403, error: "Forbidden: cross-tenant request." };
      }

      const curStatus = String(data.status || "") as BankChangeStatus;
      if (!canTransitionBankChangeStatus(curStatus, "PENDING_ADMIN_APPROVAL")) {
        return {
          ok: false as const,
          status: 400,
          error: `Request cannot be verified in current status (${curStatus}).`,
        };
      }

      const expMs =
        typeof data.otpExpiresAt?.toMillis === "function" ? data.otpExpiresAt.toMillis() : 0;
      if (!expMs || Date.now() > expMs) {
        tx.update(reqRef, { status: "EXPIRED", updatedAt: AdminTimestamp.now() });
        return { ok: false as const, status: 400, error: "OTP expired. Please submit a new request." };
      }

      const attempts = Number(data.otpAttempts || 0);
      const maxAttempts = Number(data.maxAttempts || 5);
      if (attempts >= maxAttempts) {
        tx.update(reqRef, { status: "EXPIRED", updatedAt: AdminTimestamp.now() });
        return { ok: false as const, status: 429, error: "Too many invalid OTP attempts." };
      }

      const expectedHash = String(data.otpHash || "");
      const candidateHash = hashOtp(String(data.originalEmail || ""), otp, otpSecret);

      if (!verifyOtpHash(expectedHash, candidateHash)) {
        const nextAttempts = attempts + 1;
        tx.update(reqRef, {
          otpAttempts: nextAttempts,
          ...(nextAttempts >= maxAttempts ? { status: "EXPIRED" } : {}),
          updatedAt: AdminTimestamp.now(),
        });
        return {
          ok: false as const,
          status: 400,
          error: `Invalid OTP (${maxAttempts - nextAttempts} attempts left).`,
        };
      }

      tx.update(reqRef, {
        status: "PENDING_ADMIN_APPROVAL",
        otpHash: "",
        otpVerifiedAt: AdminTimestamp.now(),
        otpVerifiedByUid: auth.uid,
        updatedAt: AdminTimestamp.now(),
      });

      return { ok: true as const };
    });

    if (!outcome.ok) {
      if (outcome.status === 429 || outcome.status === 403) {
        await logSystemEvent({
          level: "warn",
          category: "security",
          source: "/api/verify-bank-change-otp",
          message: outcome.error,
          adminId: auth.adminId,
        });
      }
      return jsonCors(req, { error: outcome.error }, outcome.status);
    }

    return jsonCors(req, {
      success: true,
      requestId,
      status: "PENDING_ADMIN_APPROVAL",
      message: "Email OTP verified! Request forwarded to Super-Admin for final approval.",
    });
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to verify OTP." }, 500);
  }
}
