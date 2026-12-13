import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { buildCorsHeaders } from "@/lib/server-auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  getOtpSecret,
  hashEmailKey,
  hashOtp,
  isValidEmail,
  normalizeEmail,
  OTP_MAX_ATTEMPTS,
  verifyOtpHash,
} from "@/lib/auth/otp-crypto";
import { logSystemEvent } from "@/lib/system-logger";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const headers = buildCorsHeaders(req);
  try {
    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`otp-verify-ip:${ip}`, 20, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: `Too many attempts. Try again in ${ipLimit.retryAfterSec}s.` },
        { status: 429, headers }
      );
    }

    const body = await req.json();
    const email = normalizeEmail(String(body?.email || ""));
    const otp = String(body?.otp || "").trim();
    const ownerName = String(body?.ownerName || "").trim();
    const businessName = String(body?.businessName || "").trim();
    const mobile = String(body?.mobile || "").trim();
    const password = String(body?.password || "");
    const state = String(body?.state || "").trim();
    const district = String(body?.district || "").trim();
    const mandal = String(body?.mandal || "").trim();
    const village = String(body?.village || "").trim();

    if (!isValidEmail(email) || !/^\d{6}$/.test(otp)) {
      return NextResponse.json(
        { error: "Enter a valid email and 6-digit verification code." },
        { status: 400, headers }
      );
    }

    if (!ownerName || !businessName || mobile.length < 10 || password.length < 6) {
      return NextResponse.json(
        { error: "Operator name, network name, 10-digit mobile, and 6+ char password are required." },
        { status: 400, headers }
      );
    }

    const adminDb = getAdminDb();
    const docId = hashEmailKey(email);
    const otpRef = adminDb.collection("email_otps").doc(docId);
    const otpSnap = await otpRef.get();

    if (!otpSnap.exists) {
      return NextResponse.json(
        { error: "Verification code expired or not found. Tap Resend Code." },
        { status: 400, headers }
      );
    }

    const otpData = otpSnap.data() || {};
    const expiresAtMs = Number(otpData.expiresAtMs || 0);
    const attempts = Number(otpData.attempts || 0);
    const storedHash = String(otpData.otpHash || "");

    if (Date.now() > expiresAtMs) {
      await otpRef.delete();
      return NextResponse.json(
        { error: "Verification code expired. Please tap Resend Code." },
        { status: 400, headers }
      );
    }

    if (attempts >= OTP_MAX_ATTEMPTS) {
      await otpRef.delete();
      return NextResponse.json(
        { error: "Too many wrong codes. Please request a new verification code." },
        { status: 429, headers }
      );
    }

    const candidateHash = hashOtp(email, otp, getOtpSecret());
    if (!verifyOtpHash(storedHash, candidateHash)) {
      const nextAttempts = attempts + 1;
      if (nextAttempts >= OTP_MAX_ATTEMPTS) {
        await otpRef.delete();
        return NextResponse.json(
          { error: "Too many wrong codes. Please request a new verification code." },
          { status: 429, headers }
        );
      }
      await otpRef.update({ attempts: nextAttempts });
      const remaining = OTP_MAX_ATTEMPTS - nextAttempts;
      return NextResponse.json(
        {
          error: `Wrong verification code. ${remaining} ${remaining === 1 ? "try" : "tries"} left.`,
        },
        { status: 400, headers }
      );
    }

    // OTP verified — delete OTP record immediately so it cannot be replayed
    await otpRef.delete();

    // Create verified Firebase Auth user
    const adminAuth = getAdminAuth();
    let uid = "";
    try {
      const userRecord = await adminAuth.createUser({
        email,
        password,
        displayName: ownerName,
        emailVerified: true,
      });
      uid = userRecord.uid;
    } catch (authErr: unknown) {
      const code = (authErr as { code?: string })?.code;
      if (code === "auth/email-already-exists") {
        return NextResponse.json(
          { error: "This email is already registered. Please sign in." },
          { status: 409, headers }
        );
      }
      throw authErr;
    }

    // Resolve trialDays from app_config/saas_plans
    let trialDays = 14;
    try {
      const plansDoc = await adminDb.collection("app_config").doc("saas_plans").get();
      if (plansDoc.exists) {
        const rawTrial = plansDoc.data()?.trialDays;
        if (typeof rawTrial === "number" && rawTrial > 0) {
          trialDays = rawTrial;
        } else if (rawTrial != null) {
          const parsed = Number(rawTrial);
          if (Number.isFinite(parsed) && parsed > 0) trialDays = parsed;
        }
      }
    } catch (_) {}

    const nowMs = Date.now();
    const trialEndsAt = AdminTimestamp.fromMillis(nowMs + trialDays * 24 * 60 * 60 * 1000);
    const nowTs = AdminTimestamp.now();

    try {
      await adminDb.collection("users").doc(uid).set({
        uid,
        email,
        name: ownerName,
        businessName,
        mobile,
        state,
        district,
        mandal,
        village,
        role: "Admin",
        adminId: uid,
        status: "active",
        emailVerified: true,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      await adminDb.collection("tenants").doc(uid).set({
        adminId: uid,
        ownerName,
        ownerEmail: email,
        businessName,
        helpline: mobile,
        state,
        district,
        mandal,
        village,
        plan: "trial",
        status: "trial",
        emailVerified: true,
        trialEndsAt,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    } catch (writeErr) {
      // Roll back Auth user if Firestore provisioning fails
      await adminAuth.deleteUser(uid).catch(() => {});
      throw writeErr;
    }

    await logSystemEvent({
      level: "warn",
      category: "security",
      source: "api/auth/verify-signup-otp",
      adminId: uid,
      message: `Verified new operator registration for ${email}`,
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        uid,
      },
      { status: 201, headers }
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("[api/auth/verify-signup-otp] Error:", errMsg);
    await logSystemEvent({
      level: "error",
      category: "security",
      source: "api/auth/verify-signup-otp",
      message: `Failed verifying signup OTP: ${errMsg}`,
    }).catch(() => {});
    return NextResponse.json(
      {
        error: "Unable to complete registration. Please try again.",
        ...(process.env.NODE_ENV !== "production" ? { debug: errMsg } : {}),
      },
      { status: 500, headers }
    );
  }
}
