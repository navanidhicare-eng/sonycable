import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import {
  buildCashfreeVendorId,
  createEasySplitVendor,
  extractVendorRemarks,
  getEasySplitVendor,
  getMasterCashfreeConfig,
  maskBankAccount,
  maskPanNumber,
  normalizeVendorKycStatus,
  updateEasySplitVendorBank,
  validateOnboardVendorInput,
  VendorKycStatus,
} from "@/lib/cashfree/easy-split-client";
import { PaymentValidationError } from "@/lib/payments/types";
import {
  buildCorsHeaders,
  getTokenProjectMismatchHint,
  verifyOperatorFirebaseToken,
} from "@/lib/server-auth";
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
      return jsonCors(req, { error: getTokenProjectMismatchHint(req) || "Unauthorized" }, 401);
    }

    const requestedOpId = req.nextUrl.searchParams.get("operatorId")?.trim() || auth.adminId;
    if (requestedOpId !== auth.adminId && auth.role !== "SuperAdmin") {
      return jsonCors(req, { error: "Forbidden: cross-tenant access denied." }, 403);
    }

    const adminDb = getAdminDb();
    const tenantRef = adminDb.collection("tenants").doc(requestedOpId);
    const tenantSnap = await tenantRef.get();
    if (!tenantSnap.exists) {
      return jsonCors(req, {
        onboarded: false,
        vendorKycStatus: "NOT_ONBOARDED",
        onlineCollectionEnabled: false,
      });
    }

    const tData = tenantSnap.data() || {};
    const vendorId = String(tData.cashfreeVendorId || "").trim();
    let kycStatus: VendorKycStatus =
      (tData.vendorKycStatus as VendorKycStatus) ||
      (vendorId ? "IN_PROGRESS" : "NOT_ONBOARDED");
    let onlineCollectionEnabled = Boolean(tData.onlineCollectionEnabled);
    let vendorRemarks = String(tData.vendorRemarks || "");

    const shouldSync = req.nextUrl.searchParams.get("sync") === "true";
    if (shouldSync && vendorId) {
      const cfVendor = await getEasySplitVendor(vendorId);
      const nextStatus = normalizeVendorKycStatus(cfVendor.status);
      const nextCollectionEnabled = nextStatus === "ACTIVE";
      const nextRemarks = extractVendorRemarks(cfVendor);
      if (
        nextStatus !== kycStatus ||
        nextCollectionEnabled !== onlineCollectionEnabled ||
        nextRemarks !== vendorRemarks
      ) {
        await tenantRef.update({
          vendorKycStatus: nextStatus,
          onlineCollectionEnabled: nextCollectionEnabled,
          vendorRemarks: nextRemarks,
          vendorSyncedAt: AdminTimestamp.now(),
        });
      }
      kycStatus = nextStatus;
      onlineCollectionEnabled = nextCollectionEnabled;
      vendorRemarks = nextRemarks;
    }

    return jsonCors(req, {
      onboarded: Boolean(vendorId),
      cashfreeVendorId: vendorId || null,
      vendorKycStatus: kycStatus,
      onlineCollectionEnabled,
      vendorRemarks,
      bankMasked: tData.bankMasked || "",
      ifsc: tData.ifsc || "",
      panMasked: tData.panMasked || "",
      accountHolder: tData.accountHolder || "",
      payoutPhone: tData.payoutPhone || "",
    });
  } catch (err: any) {
    const status = err instanceof PaymentValidationError ? err.statusCode : 500;
    return jsonCors(req, { error: err?.message || "Failed to fetch vendor onboarding status." }, status);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req, ["Admin", "SuperAdmin"]);
    if (!auth) {
      return jsonCors(req, { error: getTokenProjectMismatchHint(req) || "Unauthorized" }, 401);
    }

    const body = await req.json();
    const parsed = validateOnboardVendorInput(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message || "Invalid vendor onboarding details.";
      return jsonCors(req, { error: firstIssue }, 400);
    }

    const input = parsed.data;
    const targetAdminId = input.operatorId?.trim() || auth.adminId;
    if (targetAdminId !== auth.adminId && auth.role !== "SuperAdmin") {
      await logSystemEvent({
        level: "warn",
        category: "security",
        source: "/api/onboard-vendor",
        message: `Blocked cross-tenant onboard attempt by uid=${auth.uid} for operatorId=${targetAdminId}`,
        adminId: auth.adminId,
      });
      return jsonCors(req, { error: "Forbidden: cannot onboard another operator." }, 403);
    }

    const adminDb = getAdminDb();
    const tenantRef = adminDb.collection("tenants").doc(targetAdminId);
    const tenantSnap = await tenantRef.get();
    const existing = tenantSnap.exists ? tenantSnap.data() || {} : {};
    const existingVendorId = String(existing.cashfreeVendorId || "").trim();
    const existingStatus = String(existing.vendorKycStatus || "").toUpperCase();

    // Prevent direct overwrite once verified ACTIVE; operators must use locked 2-step bank change
    if (existingVendorId && existingStatus === "ACTIVE") {
      return jsonCors(
        req,
        {
          error:
            "Payout bank account is already verified. Use Request Bank Change (OTP + Admin Approval) to update it.",
        },
        409
      );
    }

    const vendorId = existingVendorId || buildCashfreeVendorId(targetAdminId);
    const { environment: activeCashfreeEnv } = getMasterCashfreeConfig();
    const existingEnv = String(existing.vendorEnvironment || "").toLowerCase();
    const sameEnvironment = !existingEnv || existingEnv === activeCashfreeEnv;

    let cfRes;
    if (existingVendorId && existingStatus === "ACTION_REQUIRED" && sameEnvironment) {
      try {
        // Re-submit corrected bank & PAN details for existing vendor in the same Cashfree environment
        cfRes = await updateEasySplitVendorBank(vendorId, {
          name: input.name,
          email: input.email,
          phone: input.phone,
          accountNumber: input.accountNumber,
          accountHolder: input.accountHolder,
          ifsc: input.ifsc,
          pan: input.pan,
          accountType: input.accountType,
        });
      } catch (patchErr: any) {
        // If vendor wasn't present in this Cashfree environment (404 or 400 "vendor does not exist"), create cleanly
        const missingInEnv =
          patchErr instanceof PaymentValidationError &&
          (patchErr.statusCode === 404 || /vendor does not exist|not found/i.test(patchErr.message));
        if (missingInEnv) {
          cfRes = await createEasySplitVendor({
            vendorId,
            name: input.name,
            email: input.email,
            phone: input.phone,
            accountNumber: input.accountNumber,
            accountHolder: input.accountHolder,
            ifsc: input.ifsc,
            pan: input.pan,
            accountType: input.accountType,
          });
        } else {
          throw patchErr;
        }
      }
    } else {
      cfRes = await createEasySplitVendor({
        vendorId,
        name: input.name,
        email: input.email,
        phone: input.phone,
        accountNumber: input.accountNumber,
        accountHolder: input.accountHolder,
        ifsc: input.ifsc,
        pan: input.pan,
        accountType: input.accountType,
      });
    }

    const vendorKycStatus = normalizeVendorKycStatus(cfRes.status);
    const onlineCollectionEnabled = vendorKycStatus === "ACTIVE";
    const vendorRemarks = extractVendorRemarks(cfRes);
    const bankMasked = maskBankAccount(input.accountNumber);
    const panMasked = maskPanNumber(input.pan);

    await tenantRef.set(
      {
        adminId: targetAdminId,
        cashfreeVendorId: cfRes.vendor_id || vendorId,
        vendorEnvironment: activeCashfreeEnv,
        vendorKycStatus,
        onlineCollectionEnabled,
        vendorRemarks,
        bankMasked,
        ifsc: input.ifsc,
        panMasked,
        accountHolder: input.accountHolder,
        payoutPhone: input.phone,
        payoutEmail: input.email,
        vendorOnboardedAt: existing.vendorOnboardedAt || AdminTimestamp.now(),
        vendorUpdatedAt: AdminTimestamp.now(),
        vendorUpdatedBy: auth.uid,
      },
      { merge: true }
    );

    return jsonCors(req, {
      success: true,
      onboarded: true,
      cashfreeVendorId: cfRes.vendor_id || vendorId,
      vendorKycStatus,
      onlineCollectionEnabled,
      vendorRemarks,
      bankMasked,
      ifsc: input.ifsc,
      panMasked,
      accountHolder: input.accountHolder,
      payoutPhone: input.phone,
    });
  } catch (err: any) {
    const status = err instanceof PaymentValidationError ? err.statusCode : 500;
    await logSystemEvent({
      level: status >= 500 ? "error" : "warn",
      category: "payment",
      source: "/api/onboard-vendor",
      message: err?.message || "Vendor onboarding failed.",
    });
    return jsonCors(
      req,
      { error: err?.message || "Vendor onboarding failed." },
      status
    );
  }
}
