import { NextRequest, NextResponse } from "next/server";
import { encryptNxtCredentials } from "@/lib/crypto/nxt-cipher";
import { nxtServerLogin } from "@/lib/nxt/server-client";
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
    const data = await getDocWithIdToken({
      collection: "tenant_nxt_configs",
      docId: auth.adminId,
      idToken: auth.idToken,
    });
    if (!data) {
      return jsonCors(req, { configured: false, enabled: false });
    }
    return jsonCors(req, {
      configured: Boolean(data.encryptedCreds),
      enabled: data.enabled !== false,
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
    const username = String(body?.username || "").trim();
    const password = String(body?.password || "").trim();
    const enabled = body?.enabled !== false;

    if (!username || !password) {
      return jsonCors(req, { error: "NXT Portal username and password are required." }, 400);
    }

    // Verify credentials against NXT Digital before saving
    await nxtServerLogin(username, password);
    const encryptedCreds = encryptNxtCredentials({ username, password });

    await upsertDocWithIdToken({
      collection: "tenant_nxt_configs",
      docId: auth.adminId,
      idToken: auth.idToken,
      fields: {
        adminId: auth.adminId,
        encryptedCreds,
        enabled,
        updatedAt: new Date(),
        updatedBy: auth.uid,
      },
    });

    return jsonCors(req, { success: true, configured: true, enabled });
  } catch (err: any) {
    return jsonCors(req, { error: err?.message || "Failed to verify and save NXT credentials." }, 400);
  }
}
