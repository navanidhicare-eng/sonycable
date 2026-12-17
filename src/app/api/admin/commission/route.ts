import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { validateCommissionRule } from "@/lib/payments/commission-engine";
import { PaymentValidationError } from "@/lib/payments/types";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

function jsonCors(req: NextRequest, data: any, status = 200) {
  return NextResponse.json(data, { status, headers: buildCorsHeaders(req) });
}

async function requireSuperAdmin(req: NextRequest) {
  // Check token first (0 role restriction), then explicitly return 403 for non-SuperAdmins
  const verified = await verifyOperatorFirebaseToken(req, []);
  if (!verified) {
    return { ok: false as const, status: 401, error: "Unauthorized" };
  }
  if (verified.role !== "SuperAdmin") {
    return {
      ok: false as const,
      status: 403,
      error: "Forbidden: Super-Admin access required.",
    };
  }
  return { ok: true as const, user: verified };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireSuperAdmin(req);
    if (!auth.ok) {
      return jsonCors(req, { error: auth.error }, auth.status);
    }

    const adminDb = getAdminDb();
    const [globalSnap, auditSnap] = await Promise.all([
      adminDb.collection("settings").doc("commission_config").get(),
      adminDb
        .collection("commission_audit_logs")
        .orderBy("createdAt", "desc")
        .limit(20)
        .get()
        .catch(() => null),
    ]);

    const globalConfig = globalSnap.exists ? globalSnap.data() : null;
    const auditLogs = auditSnap
      ? auditSnap.docs.map((d) => {
          const v = d.data() || {};
          return {
            id: d.id,
            scope: v.scope || "global",
            targetAdminId: v.targetAdminId || null,
            targetBusinessName: v.targetBusinessName || null,
            actorUid: v.actorUid || "",
            previousRule: v.previousRule || null,
            newRule: v.newRule || null,
            createdAt:
              typeof v.createdAt?.toDate === "function"
                ? v.createdAt.toDate().toISOString()
                : null,
          };
        })
      : [];

    return jsonCors(req, {
      globalConfig: globalConfig
        ? {
            feeType: globalConfig.feeType,
            feeValue: Number(globalConfig.feeValue ?? 0),
            passPgFeesToVendor: Boolean(globalConfig.passPgFeesToVendor),
            updatedAt:
              typeof globalConfig.updatedAt?.toDate === "function"
                ? globalConfig.updatedAt.toDate().toISOString()
                : null,
          }
        : null,
      auditLogs,
    });
  } catch (err: any) {
    return jsonCors(
      req,
      { error: err?.message || "Failed to load commission configuration." },
      500
    );
  }
}

async function handleUpdateCommission(req: NextRequest) {
  try {
    const auth = await requireSuperAdmin(req);
    if (!auth.ok) {
      return jsonCors(req, { error: auth.error }, auth.status);
    }

    const body = await req.json();
    const scope = body?.scope === "operator" ? "operator" : "global";
    const adminDb = getAdminDb();
    const now = AdminTimestamp.now();

    if (scope === "global") {
      const newRule = validateCommissionRule({
        feeType: body?.feeType,
        feeValue: body?.feeValue,
        passPgFeesToVendor: body?.passPgFeesToVendor,
      });

      const globalRef = adminDb.collection("settings").doc("commission_config");
      const auditRef = adminDb.collection("commission_audit_logs").doc();

      await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(globalRef);
        const prev = snap.exists ? snap.data() : null;
        tx.set(
          globalRef,
          {
            ...newRule,
            updatedAt: now,
            updatedBy: auth.user.uid,
          },
          { merge: true }
        );
        tx.set(auditRef, {
          scope: "global",
          targetAdminId: null,
          targetBusinessName: "Global Default",
          actorUid: auth.user.uid,
          previousRule: prev
            ? {
                feeType: prev.feeType,
                feeValue: Number(prev.feeValue ?? 0),
                passPgFeesToVendor: Boolean(prev.passPgFeesToVendor),
              }
            : null,
          newRule,
          createdAt: now,
        });
      });

      return jsonCors(req, { success: true, scope: "global", rule: newRule });
    }

    // Operator-specific override
    const adminId = String(body?.adminId || "").trim();
    if (!adminId) {
      return jsonCors(req, { error: "Target operator adminId is required." }, 400);
    }

    const clearOverride = body?.clearOverride === true;
    const newRule = clearOverride
      ? null
      : validateCommissionRule({
          feeType: body?.feeType,
          feeValue: body?.feeValue,
          passPgFeesToVendor: body?.passPgFeesToVendor,
        });

    const tenantRef = adminDb.collection("tenants").doc(adminId);
    const auditRef = adminDb.collection("commission_audit_logs").doc();

    await adminDb.runTransaction(async (tx) => {
      const tSnap = await tx.get(tenantRef);
      if (!tSnap.exists) {
        throw new PaymentValidationError("Target operator account not found.", 404);
      }
      const tData = tSnap.data() || {};
      const prevOverride = tData.commissionOverride || null;

      tx.update(tenantRef, {
        commissionOverride: newRule
          ? {
              ...newRule,
              updatedAt: now,
              updatedBy: auth.user.uid,
            }
          : null,
        updatedAt: now,
      });

      tx.set(auditRef, {
        scope: "operator",
        targetAdminId: adminId,
        targetBusinessName: String(tData.businessName || adminId),
        actorUid: auth.user.uid,
        previousRule: prevOverride
          ? {
              feeType: prevOverride.feeType,
              feeValue: Number(prevOverride.feeValue ?? 0),
              passPgFeesToVendor: Boolean(prevOverride.passPgFeesToVendor),
            }
          : null,
        newRule,
        createdAt: now,
      });
    });

    return jsonCors(req, {
      success: true,
      scope: "operator",
      adminId,
      commissionOverride: newRule,
    });
  } catch (err: any) {
    const status = err instanceof PaymentValidationError ? err.statusCode : 500;
    return jsonCors(
      req,
      { error: err?.message || "Failed to update commission configuration." },
      status
    );
  }
}

export async function PUT(req: NextRequest) {
  return handleUpdateCommission(req);
}

export async function POST(req: NextRequest) {
  return handleUpdateCommission(req);
}
