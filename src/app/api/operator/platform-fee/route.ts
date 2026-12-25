import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import {
  normalizeCustomerPlatformFee,
  validateCustomerPlatformFee,
} from "@/lib/payments/commission-engine";
import { PaymentValidationError } from "@/lib/payments/types";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";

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

    const snap = await getAdminDb().collection("tenants").doc(auth.adminId).get();
    const tenantData = snap.exists ? snap.data() || {} : {};
    const normalized = normalizeCustomerPlatformFee(tenantData.customerPlatformFee);
    return jsonCors(req, normalized);
  } catch (err: any) {
    return jsonCors(
      req,
      { error: err?.message || "Failed to load customer platform fee setting." },
      500
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req, ["Admin", "SuperAdmin"]);
    if (!auth) {
      return jsonCors(req, { error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const normalized = validateCustomerPlatformFee({
      feeType: body?.feeType,
      feeValue: body?.feeValue,
    });

    const now = AdminTimestamp.now();
    await getAdminDb()
      .collection("tenants")
      .doc(auth.adminId)
      .set(
        {
          customerPlatformFee: {
            feeType: normalized.feeType,
            feeValue: normalized.feeValue,
            updatedAt: now,
            updatedBy: auth.uid,
          },
          updatedAt: now,
        },
        { merge: true }
      );

    return jsonCors(req, { success: true, ...normalized });
  } catch (err: any) {
    if (err instanceof PaymentValidationError) {
      return jsonCors(req, { error: err.message }, err.statusCode);
    }
    return jsonCors(
      req,
      { error: err?.message || "Failed to update customer platform fee." },
      400
    );
  }
}
