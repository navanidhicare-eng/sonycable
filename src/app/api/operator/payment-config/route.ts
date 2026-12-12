import { NextRequest, NextResponse } from "next/server";
import { encryptSecretJson } from "@/lib/crypto/nxt-cipher";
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

async function verifyOperatorToken(req: NextRequest): Promise<{ uid: string; adminId: string; idToken: string } | null> {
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
    const auth = await verifyOperatorToken(req);
    if (!auth) {
      return jsonCors({ error: "Unauthorized" }, 401);
    }
    const d = await getDocWithIdToken({
      collection: "tenant_payment_configs",
      docId: auth.adminId,
      idToken: auth.idToken,
    });
    if (!d) {
      return jsonCors({ configured: false });
    }
    return jsonCors({
      configured: Boolean(d.encryptedCreds),
      provider: d.provider || "cashfree",
      environment: d.environment || "sandbox",
      maskedKey: d.maskedKey || "",
      enabled: d.enabled !== false,
    });
  } catch (err: any) {
    return jsonCors({ error: err?.message || "Failed to read config." }, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyOperatorToken(req);
    if (!auth) {
      return jsonCors({ error: "Unauthorized" }, 401);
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
      return jsonCors({ error: "Provider must be cashfree or razorpay." }, 400);
    }
    if (!keyId || !keySecret) {
      return jsonCors({ error: "Both App ID / Key ID and Secret Key are required." }, 400);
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

    return jsonCors({
      success: true,
      configured: true,
      provider,
      environment,
      maskedKey,
      enabled,
    });
  } catch (err: any) {
    return jsonCors({ error: err?.message || "Failed to save payment gateway settings." }, 400);
  }
}
