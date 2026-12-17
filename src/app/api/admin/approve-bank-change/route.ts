import { NextRequest, NextResponse } from "next/server";
import {
  BankChangeStatus,
  canTransitionBankChangeStatus,
} from "@/lib/cashfree/bank-change-service";
import {
  getMasterCashfreeConfig,
  normalizeVendorKycStatus,
  updateEasySplitVendorBank,
} from "@/lib/cashfree/easy-split-client";
import { decryptSecretJson } from "@/lib/crypto/nxt-cipher";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { PaymentValidationError } from "@/lib/payments/types";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";
import { logSystemEvent } from "@/lib/system-logger";

interface DecryptedBankPayload {
  accountNumber: string;
  accountHolder: string;
  ifsc: string;
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

function jsonCors(req: NextRequest, data: any, status = 200) {
  return NextResponse.json(data, { status, headers: buildCorsHeaders(req) });
}

async function requireSuperAdmin(req: NextRequest) {
  const verified = await verifyOperatorFirebaseToken(req, []);
  if (!verified) return { ok: false as const, status: 401, error: "Unauthorized" };
  if (verified.role !== "SuperAdmin") {
    return { ok: false as const, status: 403, error: "Forbidden: Super-Admin approval required." };
  }
  return { ok: true as const, user: verified };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireSuperAdmin(req);
    if (!auth.ok) return jsonCors(req, { error: auth.error }, auth.status);

    const adminDb = getAdminDb();
    const snap = await adminDb
      .collection("vendor_bank_change_requests")
      .limit(50)
      .get();

    const requests = snap.docs
      .map((d) => {
        const v = d.data() || {};
        const createdMs = typeof v.createdAt?.toMillis === "function" ? v.createdAt.toMillis() : 0;
        return {
          requestId: d.id,
          adminId: String(v.adminId || ""),
          businessName: String(v.businessName || ""),
          cashfreeVendorId: String(v.cashfreeVendorId || ""),
          originalEmail: String(v.originalEmail || ""),
          originalPhone: String(v.originalPhone || ""),
          oldBankMasked: String(v.oldBankMasked || ""),
          oldIfsc: String(v.oldIfsc || ""),
          maskedBankAccount: String(v.maskedBankAccount || ""),
          newIfsc: String(v.newIfsc || ""),
          newAccountHolder: String(v.newAccountHolder || ""),
          reason: String(v.reason || ""),
          status: String(v.status || ""),
          rejectionReason: v.rejectionReason ? String(v.rejectionReason) : null,
          createdMs,
          createdAt: createdMs ? new Date(createdMs).toISOString() : null,
        };
      })
      .sort((a, b) => b.createdMs - a.createdMs);

    return jsonCors(req, { requests });
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to list bank change requests." }, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireSuperAdmin(req);
    if (!auth.ok) return jsonCors(req, { error: auth.error }, auth.status);

    const body = await req.json();
    const requestId = String(body?.requestId || "").trim();
    const decision = body?.decision === "reject" ? "reject" : "approve";
    const rejectionReason = String(body?.rejectionReason || "").trim().slice(0, 200);

    if (!requestId) {
      return jsonCors(req, { error: "requestId is required." }, 400);
    }

    const adminDb = getAdminDb();
    const reqRef = adminDb.collection("vendor_bank_change_requests").doc(requestId);
    const reqSnap = await reqRef.get();
    if (!reqSnap.exists) {
      return jsonCors(req, { error: "Bank change request not found." }, 404);
    }

    const reqData = reqSnap.data() || {};
    const curStatus = String(reqData.status || "") as BankChangeStatus;
    const targetNextStatus: BankChangeStatus = decision === "reject" ? "REJECTED" : "APPROVED";

    if (!canTransitionBankChangeStatus(curStatus, targetNextStatus)) {
      return jsonCors(
        req,
        {
          error: `Cannot ${decision} request in status "${curStatus}". OTP verification is required first.`,
        },
        400
      );
    }

    const adminId = String(reqData.adminId || "");
    const vendorId = String(reqData.cashfreeVendorId || "");
    const auditRef = adminDb.collection("bank_change_audit_logs").doc();
    const now = AdminTimestamp.now();

    if (decision === "reject") {
      await adminDb.runTransaction(async (tx) => {
        const fresh = await tx.get(reqRef);
        if (!canTransitionBankChangeStatus(fresh.data()?.status as BankChangeStatus, "REJECTED")) {
          throw new PaymentValidationError("Request status already changed.", 409);
        }
        tx.update(reqRef, {
          status: "REJECTED",
          rejectionReason: rejectionReason || "Rejected by Super-Admin",
          reviewedByUid: auth.user.uid,
          reviewedAt: now,
          updatedAt: now,
        });
        tx.set(auditRef, {
          requestId,
          adminId,
          vendorId,
          decision: "REJECTED",
          rejectionReason: rejectionReason || "Rejected by Super-Admin",
          oldBankMasked: reqData.oldBankMasked || "",
          newBankMasked: reqData.maskedBankAccount || "",
          actorUid: auth.user.uid,
          createdAt: now,
        });
      });

      return jsonCors(req, { success: true, requestId, status: "REJECTED" });
    }

    // Approve -> decrypt new bank payload, update Cashfree via PATCH, lock tenant updates atomically
    const newBank = decryptSecretJson<DecryptedBankPayload>(
      String(reqData.encryptedNewBankPayload || "")
    );
    const { environment: activeCashfreeEnv } = getMasterCashfreeConfig();
    const cfRes = await updateEasySplitVendorBank(vendorId, {
      accountNumber: newBank.accountNumber,
      accountHolder: newBank.accountHolder,
      ifsc: newBank.ifsc,
    });

    const nextKycStatus = normalizeVendorKycStatus(cfRes.status);
    const tenantRef = adminDb.collection("tenants").doc(adminId);

    await adminDb.runTransaction(async (tx) => {
      const freshReq = await tx.get(reqRef);
      if (!canTransitionBankChangeStatus(freshReq.data()?.status as BankChangeStatus, "APPROVED")) {
        throw new PaymentValidationError("Request already processed.", 409);
      }
      tx.update(reqRef, {
        status: "APPROVED",
        encryptedNewBankPayload: "",
        reviewedByUid: auth.user.uid,
        reviewedAt: now,
        updatedAt: now,
      });
      tx.update(tenantRef, {
        bankMasked: String(reqData.maskedBankAccount || ""),
        ifsc: String(reqData.newIfsc || ""),
        accountHolder: String(reqData.newAccountHolder || ""),
        vendorEnvironment: activeCashfreeEnv,
        vendorKycStatus: nextKycStatus,
        onlineCollectionEnabled: nextKycStatus === "ACTIVE",
        vendorUpdatedAt: now,
        vendorUpdatedBy: auth.user.uid,
      });
      tx.set(auditRef, {
        requestId,
        adminId,
        vendorId,
        decision: "APPROVED",
        oldBankMasked: reqData.oldBankMasked || "",
        oldIfsc: reqData.oldIfsc || "",
        newBankMasked: reqData.maskedBankAccount || "",
        newIfsc: reqData.newIfsc || "",
        newAccountHolder: reqData.newAccountHolder || "",
        cashfreeStatus: nextKycStatus,
        actorUid: auth.user.uid,
        createdAt: now,
      });
    });

    await logSystemEvent({
      level: "warn",
      category: "security",
      source: "/api/admin/approve-bank-change",
      message: `Approved vendor bank change (${reqData.oldBankMasked || "?"} -> ${reqData.maskedBankAccount})`,
      adminId,
    });

    return jsonCors(req, {
      success: true,
      requestId,
      status: "APPROVED",
      vendorKycStatus: nextKycStatus,
    });
  } catch (err: any) {
    const status = err instanceof PaymentValidationError ? err.statusCode : 500;
    return jsonCors(
      req,
      { error: err?.message || "Failed to process bank change approval." },
      status
    );
  }
}
