import { NextRequest, NextResponse } from "next/server";
import { encryptNxtCredentials } from "@/lib/crypto/nxt-cipher";
import { nxtServerLogin } from "@/lib/nxt/server-client";
import { getDocWithIdToken, upsertDocWithIdToken } from "@/lib/firebase-rest-write";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

function jsonCors(data: any, status = 200) {
  return NextResponse.json(data, { status, headers: CORS_HEADERS });
}

async function verifyFirebaseIdToken(req: NextRequest): Promise<{ uid: string; adminId: string; idToken: string } | null> {
  const authHeader = req.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "";
  if (!idToken || !apiKey) return null;

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!res.ok) return null;
  const data = await res.json();
  const uid = data?.users?.[0]?.localId ? String(data.users[0].localId) : "";
  if (!uid) return null;

  const uData = await getDocWithIdToken({ collection: "users", docId: uid, idToken });
  if (!uData) return null;
  const role = String(uData.role || "");
  if (role !== "Admin" && role !== "SuperAdmin") return null;

  return { uid, adminId: String(uData.adminId || uid), idToken };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyFirebaseIdToken(req);
    if (!auth) {
      return jsonCors({ error: "Unauthorized" }, 401);
    }
    const data = await getDocWithIdToken({
      collection: "tenant_nxt_configs",
      docId: auth.adminId,
      idToken: auth.idToken,
    });
    if (!data) {
      return jsonCors({ configured: false, enabled: false });
    }
    return jsonCors({
      configured: Boolean(data.encryptedCreds),
      enabled: data.enabled !== false,
    });
  } catch (err: any) {
    return jsonCors({ error: err?.message || "Failed to read config." }, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyFirebaseIdToken(req);
    if (!auth) {
      return jsonCors({ error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const username = String(body?.username || "").trim();
    const password = String(body?.password || "").trim();
    const enabled = body?.enabled !== false;

    if (!username || !password) {
      return jsonCors({ error: "NXT Portal username and password are required." }, 400);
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

    return jsonCors({ success: true, configured: true, enabled });
  } catch (err: any) {
    return jsonCors({ error: err?.message || "Failed to verify and save NXT credentials." }, 400);
  }
}
