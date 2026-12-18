import { NextRequest, NextResponse } from "next/server";
import { retryQueueItemNow } from "@/lib/nxt/queue-worker";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";

export const maxDuration = 60;

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const headers = buildCorsHeaders(req);
  try {
    const auth = await verifyOperatorFirebaseToken(req, ["SuperAdmin", "Admin"]);
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
    }

    const body = await req.json();
    const paymentDocId = String(body?.paymentDocId || "").trim();
    if (!paymentDocId || paymentDocId.length > 128) {
      return NextResponse.json(
        { error: "Valid paymentDocId is required." },
        { status: 400, headers }
      );
    }

    const callerAdminId = auth.role === "SuperAdmin" ? undefined : auth.adminId;
    const outcome = await retryQueueItemNow(paymentDocId, callerAdminId);
    return NextResponse.json({ success: true, ...outcome }, { headers });
  } catch (err: any) {
    const status = String(err?.message || "").startsWith("Forbidden") ? 403 : 500;
    return NextResponse.json(
      { error: err?.message || "Failed to retry NXT queue item." },
      { status, headers }
    );
  }
}
