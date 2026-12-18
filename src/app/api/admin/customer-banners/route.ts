import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import {
  customerPromoConfigSchema,
  DEFAULT_CUSTOMER_PROMO_CONFIG,
  normalizePromoConfig,
} from "@/lib/promo-banners";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";

const SETTINGS_DOC = "customer_promo_config";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

function jsonCors(req: NextRequest, data: any, status = 200) {
  return NextResponse.json(data, { status, headers: buildCorsHeaders(req) });
}

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req, []);
    if (!auth) return jsonCors(req, { error: "Unauthorized" }, 401);
    if (auth.role !== "SuperAdmin") {
      return jsonCors(req, { error: "Forbidden: SuperAdmin access required." }, 403);
    }

    const snap = await getAdminDb().collection("settings").doc(SETTINGS_DOC).get();
    const config = snap.exists
      ? normalizePromoConfig(snap.data())
      : { ...DEFAULT_CUSTOMER_PROMO_CONFIG };

    return jsonCors(req, { config });
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to load promo banners." }, 500);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req, []);
    if (!auth) return jsonCors(req, { error: "Unauthorized" }, 401);
    if (auth.role !== "SuperAdmin") {
      return jsonCors(req, { error: "Forbidden: SuperAdmin access required." }, 403);
    }

    const body = await req.json();
    const parsed = customerPromoConfigSchema.safeParse(body);
    if (!parsed.success) {
      return jsonCors(
        req,
        { error: parsed.error.errors[0]?.message || "Invalid banner settings." },
        400
      );
    }

    const cleanConfig = parsed.data;
    await getAdminDb()
      .collection("settings")
      .doc(SETTINGS_DOC)
      .set(
        {
          ...cleanConfig,
          updatedAt: AdminTimestamp.now(),
          updatedBy: auth.uid,
        },
        { merge: false }
      );

    return jsonCors(req, { success: true, config: cleanConfig });
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to save promo banners." }, 500);
  }
}
