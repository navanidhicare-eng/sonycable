import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { reconcileEasySplitOrder } from "@/lib/payments/reconcile-order";
import { buildCorsHeaders, verifyOperatorFirebaseToken } from "@/lib/server-auth";
import { logSystemEvent } from "@/lib/system-logger";

const STUCK_AGE_MS = 2 * 60 * 1000; // 2 minutes threshold

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

function isAuthorizedCron(req: NextRequest): boolean {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (!cronSecret) return false;
  const headerSecret = req.headers.get("x-cron-secret")?.trim() || "";
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  return headerSecret === cronSecret || bearer === cronSecret;
}

export async function POST(req: NextRequest) {
  const headers = buildCorsHeaders(req);
  try {
    const cronOk = isAuthorizedCron(req);
    const operator = cronOk ? null : await verifyOperatorFirebaseToken(req, ["SuperAdmin", "Admin"]);

    if (!cronOk && !operator) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
    }

    const adminDb = getAdminDb();
    let baseQuery = adminDb
      .collection("payment_intents")
      .where("status", "in", ["CREATED", "PENDING"]);

    if (operator && operator.role !== "SuperAdmin") {
      baseQuery = baseQuery.where("adminId", "==", operator.adminId);
    }

    const snap = await baseQuery.limit(50).get();
    const cutoffMs = Date.now() - STUCK_AGE_MS;

    const candidates = snap.docs.filter((d) => {
      const data = d.data() || {};
      if (data.splitMode !== "easy_split") return false;
      const createdAt = data.createdAt;
      const ms =
        typeof createdAt?.toMillis === "function"
          ? createdAt.toMillis()
          : createdAt instanceof Date
            ? createdAt.getTime()
            : 0;
      return ms > 0 && ms <= cutoffMs;
    });

    let settled = 0;
    let stillPending = 0;
    let failed = 0;
    const errors: Array<{ orderId: string; error: string }> = [];

    for (const doc of candidates.slice(0, 25)) {
      try {
        const res = await reconcileEasySplitOrder(doc.id, "webhook");
        if (res.status === "PAID" || res.status === "SETTLED") settled++;
        else if (res.status === "FAILED") failed++;
        else stillPending++;
      } catch (err: any) {
        errors.push({ orderId: doc.id, error: err?.message || "Poll failed" });
      }
    }

    if (errors.length > 0) {
      await logSystemEvent({
        level: "warn",
        category: "payment",
        source: "/api/payments/reconcile-pending",
        message: `Pending order poller completed with ${errors.length} error(s).`,
        metadata: { settled, stillPending, failed, errorsCount: errors.length },
      });
    }

    return NextResponse.json(
      {
        checked: Math.min(candidates.length, 25),
        settled,
        stillPending,
        failed,
        errors,
      },
      { headers }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to reconcile pending orders." },
      { status: 500, headers }
    );
  }
}
