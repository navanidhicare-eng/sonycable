import { NextRequest, NextResponse } from "next/server";
import {
  generateNumericOtp,
  getBankChangeOtpSecret,
  hashOtp,
  OTP_EXPIRY_MINUTES,
  OTP_MAX_ATTEMPTS,
} from "@/lib/auth/otp-crypto";
import {
  bankChangeRequestSchema,
  hasForbiddenContactMutationFields,
  maskEmailAddress,
} from "@/lib/cashfree/bank-change-service";
import { maskBankAccount } from "@/lib/cashfree/easy-split-client";
import { encryptSecretJson } from "@/lib/crypto/nxt-cipher";
import { sendBankChangeOtpEmail } from "@/lib/email/brevo-mailer";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { checkRateLimit } from "@/lib/rate-limit";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";
import { logSystemEvent } from "@/lib/system-logger";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

function jsonCors(req: NextRequest, data: any, status = 200) {
  return NextResponse.json(data, { status, headers: buildCorsHeaders(req) });
}

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req, ["Admin", "SuperAdmin"]);
    if (!auth) {
      return jsonCors(req, { error: "Unauthorized" }, 401);
    }

    const adminDb = getAdminDb();
    const snap = await adminDb
      .collection("vendor_bank_change_requests")
      .where("adminId", "==", auth.adminId)
      .limit(15)
      .get();

    const items = snap.docs
      .map((d) => {
        const v = d.data() || {};
        const createdMs = typeof v.createdAt?.toMillis === "function" ? v.createdAt.toMillis() : 0;
        return {
          requestId: d.id,
          status: String(v.status || "PENDING_OTP"),
          maskedBankAccount: String(v.maskedBankAccount || ""),
          newIfsc: String(v.newIfsc || ""),
          newAccountHolder: String(v.newAccountHolder || ""),
          rejectionReason: v.rejectionReason ? String(v.rejectionReason) : null,
          createdMs,
          createdAt: createdMs ? new Date(createdMs).toISOString() : null,
        };
      })
      .sort((a, b) => b.createdMs - a.createdMs);

    return jsonCors(req, {
      latestRequest: items[0] || null,
    });
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to fetch bank change status." }, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req, ["Admin", "SuperAdmin"]);
    if (!auth) {
      return jsonCors(req, { error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    if (hasForbiddenContactMutationFields(body)) {
      await logSystemEvent({
        level: "warn",
        category: "security",
        source: "/api/request-bank-change",
        message: "Blocked attempt to modify phone/email inside bank change request.",
        adminId: auth.adminId,
      });
      return jsonCors(
        req,
        {
          error:
            "Security rule: Registered phone and email cannot be changed during a bank account update.",
        },
        400
      );
    }

    const parsed = bankChangeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonCors(
        req,
        { error: parsed.error.issues[0]?.message || "Invalid bank details." },
        400
      );
    }

    const rl = checkRateLimit(`bank_change_otp:${auth.adminId}`, 4, 15 * 60 * 1000);
    if (!rl.allowed) {
      return jsonCors(
        req,
        { error: `Too many bank-change OTP requests. Try again in ${rl.retryAfterSec}s.` },
        429
      );
    }

    const adminDb = getAdminDb();
    const tenantSnap = await adminDb.collection("tenants").doc(auth.adminId).get();
    if (!tenantSnap.exists) {
      return jsonCors(req, { error: "Operator profile not found." }, 404);
    }

    const tData = tenantSnap.data() || {};
    const vendorId = String(tData.cashfreeVendorId || "").trim();
    if (!vendorId) {
      return jsonCors(
        req,
        { error: "Complete initial vendor bank onboarding before requesting a bank change." },
        400
      );
    }

    const originalEmail = String(tData.payoutEmail || tData.ownerEmail || "").trim().toLowerCase();
    const originalPhone = String(tData.payoutPhone || tData.helpline || "").trim();
    if (!originalEmail) {
      return jsonCors(
        req,
        { error: "Registered email address missing on operator profile for OTP verification." },
        400
      );
    }

    const input = parsed.data;
    const maskedBankAccount = maskBankAccount(input.accountNumber);
    const encryptedNewBankPayload = encryptSecretJson({
      accountNumber: input.accountNumber,
      accountHolder: input.accountHolder,
      ifsc: input.ifsc,
    });

    const otp = generateNumericOtp();
    const otpHash = hashOtp(originalEmail, otp, getBankChangeOtpSecret());
    const now = new Date();
    const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000);

    const reqRef = adminDb.collection("vendor_bank_change_requests").doc();
    await reqRef.set({
      adminId: auth.adminId,
      businessName: String(tData.businessName || "Operator"),
      cashfreeVendorId: vendorId,
      originalEmail,
      originalPhone,
      oldBankMasked: String(tData.bankMasked || ""),
      oldIfsc: String(tData.ifsc || ""),
      encryptedNewBankPayload,
      maskedBankAccount,
      newIfsc: input.ifsc,
      newAccountHolder: input.accountHolder,
      reason: input.reason || "",
      otpHash,
      otpAttempts: 0,
      maxAttempts: OTP_MAX_ATTEMPTS,
      otpExpiresAt: AdminTimestamp.fromDate(expiresAt),
      otpChannel: "email",
      status: "PENDING_OTP",
      requestedByUid: auth.uid,
      createdAt: AdminTimestamp.now(),
      updatedAt: AdminTimestamp.now(),
    });

    await sendBankChangeOtpEmail({
      toEmail: originalEmail,
      businessName: String(tData.businessName || "CableKhata Operator"),
      maskedBankAccount,
      ifsc: input.ifsc,
      accountHolder: input.accountHolder,
      otp,
      expiryMinutes: OTP_EXPIRY_MINUTES,
    });

    return jsonCors(req, {
      success: true,
      requestId: reqRef.id,
      status: "PENDING_OTP",
      sentToEmailMasked: maskEmailAddress(originalEmail),
      maskedBankAccount,
      newIfsc: input.ifsc,
    });
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to initiate bank change request." }, 500);
  }
}
