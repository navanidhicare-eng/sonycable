import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { buildCorsHeaders } from "@/lib/server-auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { sendSignupOtpEmail } from "@/lib/email/brevo-mailer";
import {
  generateNumericOtp,
  getOtpSecret,
  hashEmailKey,
  hashOtp,
  isValidEmail,
  normalizeEmail,
  OTP_EXPIRY_MINUTES,
  OTP_RESEND_COOLDOWN_SEC,
} from "@/lib/auth/otp-crypto";
import { logSystemEvent } from "@/lib/system-logger";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const headers = buildCorsHeaders(req);
  try {
    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`otp-send-ip:${ip}`, 10, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${ipLimit.retryAfterSec}s.` },
        { status: 429, headers }
      );
    }

    const body = await req.json();
    const email = normalizeEmail(String(body?.email || ""));
    if (!isValidEmail(email)) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400, headers }
      );
    }

    const emailLimit = checkRateLimit(`otp-send-email:${email}`, 4, 10 * 60 * 1000);
    if (!emailLimit.allowed) {
      return NextResponse.json(
        { error: `Please wait ${emailLimit.retryAfterSec}s before requesting another code.` },
        { status: 429, headers }
      );
    }

    // Ensure email is not already registered before sending an OTP
    const adminAuth = getAdminAuth();
    try {
      await adminAuth.getUserByEmail(email);
      return NextResponse.json(
        { error: "This email is already registered. Please sign in." },
        { status: 409, headers }
      );
    } catch (authErr: unknown) {
      const code = (authErr as { code?: string })?.code;
      if (code && code !== "auth/user-not-found") {
        throw authErr;
      }
    }

    const adminDb = getAdminDb();
    const docId = hashEmailKey(email);
    const otpRef = adminDb.collection("email_otps").doc(docId);
    const existingSnap = await otpRef.get();
    const nowMs = Date.now();

    if (existingSnap.exists) {
      const lastSentMs = existingSnap.data()?.lastSentAtMs as number | undefined;
      if (lastSentMs && nowMs - lastSentMs < OTP_RESEND_COOLDOWN_SEC * 1000) {
        const waitSec = Math.ceil(
          (OTP_RESEND_COOLDOWN_SEC * 1000 - (nowMs - lastSentMs)) / 1000
        );
        return NextResponse.json(
          { error: `Please wait ${waitSec}s before resending the code.` },
          { status: 429, headers }
        );
      }
    }

    const otp = generateNumericOtp();
    const otpHash = hashOtp(email, otp, getOtpSecret());
    const expiresAtMs = nowMs + OTP_EXPIRY_MINUTES * 60 * 1000;

    await otpRef.set({
      emailHash: docId,
      otpHash,
      attempts: 0,
      lastSentAtMs: nowMs,
      expiresAtMs,
      createdAt: AdminTimestamp.now(),
    });

    await sendSignupOtpEmail({
      toEmail: email,
      otp,
      expiryMinutes: OTP_EXPIRY_MINUTES,
    });

    return NextResponse.json(
      {
        success: true,
        cooldownSec: OTP_RESEND_COOLDOWN_SEC,
        expiresInMinutes: OTP_EXPIRY_MINUTES,
      },
      { status: 200, headers }
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("[api/auth/send-signup-otp] Error:", errMsg);
    await logSystemEvent({
      level: "error",
      category: "security",
      source: "api/auth/send-signup-otp",
      message: `Failed sending signup OTP: ${errMsg}`,
    }).catch(() => {});
    return NextResponse.json(
      {
        error: "Unable to send verification code right now. Please try again.",
        ...(process.env.NODE_ENV !== "production" ? { debug: errMsg } : {}),
      },
      { status: 500, headers }
    );
  }
}
