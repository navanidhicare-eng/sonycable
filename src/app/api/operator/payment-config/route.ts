import { NextRequest, NextResponse } from "next/server";
import { encryptSecretJson } from "@/lib/crypto/nxt-cipher";
import { getDocWithIdToken, upsertDocWithIdToken } from "@/lib/firebase-rest-write";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

function jsonCors(req: NextRequest, data: any, status = 200) {
  return NextResponse.json(data, { status, headers: buildCorsHeaders(req) });
}

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req);
    if (!auth) {
      return jsonCors(req, { error: "Unauthorized" }, 401);
    }
    const d = await getDocWithIdToken({
      collection: "tenant_payment_configs",
      docId: auth.adminId,
      idToken: auth.idToken,
    });
    if (!d) {
      return jsonCors(req, { configured: false });
    }
    return jsonCors(req, {
      configured: Boolean(d.encryptedCreds),
      provider: d.provider || "cashfree",
      environment: d.environment || "sandbox",
      maskedKey: d.maskedKey || "",
      enabled: d.enabled !== false,
    });
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to read config." }, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyOperatorFirebaseToken(req);
    if (!auth) {
      return jsonCors(req, { error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const provider = String(body?.provider || "").trim().toLowerCase();
    const keyId = String(body?.keyId || "").trim();
    const keySecret = String(body?.keySecret || "").trim();
    const environment = String(body?.environment || "production").trim().toLowerCase() === "sandbox"
      ? "sandbox"
      : "production";
    const enabled = body?.enabled !== false;

    if (provider !== "cashfree" && provider !== "razorpay") {
      return jsonCors(req, { error: "Provider must be cashfree or razorpay." }, 400);
    }
    if (!keyId || !keySecret) {
      return jsonCors(req, { error: "Both App ID / Key ID and Secret Key are required." }, 400);
    }

    const encryptedCreds = encryptSecretJson({
      provider,
      keyId,
      keySecret,
      environment,
    });
    const maskedKey = keyId.length > 6 ? `${keyId.slice(0, 4)}...${keyId.slice(-4)}` : "****";

    await upsertDocWithIdToken({
      collection: "tenant_payment_configs",
      docId: auth.adminId,
      idToken: auth.idToken,
      fields: {
        adminId: auth.adminId,
        provider,
        environment,
        maskedKey,
        encryptedCreds,
        enabled,
        updatedAt: new Date(),
        updatedBy: auth.uid,
      },
    });

    return jsonCors(req, {
      success: true,
      configured: true,
      provider,
      environment,
      maskedKey,
      enabled,
    });
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to save payment gateway settings." }, 400);
  }
}
