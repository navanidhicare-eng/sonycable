import { NextRequest, NextResponse } from "next/server";
import { sweepDueNxtQueueJobs } from "@/lib/nxt/queue-worker";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";

export const maxDuration = 60;

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

function isAuthorizedCron(req: NextRequest): boolean {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (!cronSecret) return false;
  const headerSecret = req.headers.get("x-cron-secret")?.trim() || "";
  const bearer = (req.headers.get("authorization") || "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  return headerSecret === cronSecret || bearer === cronSecret;
}

async function handleDrainRequest(req: NextRequest) {
  const headers = buildCorsHeaders(req);
  try {
    const cronOk = isAuthorizedCron(req);
    const operator = cronOk
      ? null
      : await verifyOperatorFirebaseToken(req, ["SuperAdmin", "Admin"]);

    if (!cronOk && !operator) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
    }

    let requestedAdminId = "";
    if (req.method === "POST") {
      try {
        const body = await req.json();
        requestedAdminId = String(body?.adminId || "").trim();
      } catch {
        // empty body is valid
      }
    }

    const onlyAdminId =
      operator && operator.role !== "SuperAdmin"
        ? operator.adminId
        : requestedAdminId || undefined;

    const result = await sweepDueNxtQueueJobs({ onlyAdminId });
    return NextResponse.json({ success: true, ...result }, { headers });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to drain NXT queue." },
      { status: 500, headers }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleDrainRequest(req);
}

export async function POST(req: NextRequest) {
  return handleDrainRequest(req);
}
