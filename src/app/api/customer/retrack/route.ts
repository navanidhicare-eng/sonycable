import { NextRequest, NextResponse } from "next/server";
import { AdminTimestamp, getAdminDb } from "@/lib/firebase-admin";
import { extractCustomerToken, verifyCustomerToken } from "@/lib/crypto/customer-token";
import { decryptNxtCredentials } from "@/lib/crypto/nxt-cipher";
import { nxtServerRetrackStb } from "@/lib/nxt/server-client";
import { checkRateLimit, checkRetrackRateLimit, getClientIp } from "@/lib/rate-limit";
import { logSystemEvent } from "@/lib/system-logger";

const MAX_RETRACKS_PER_DAY = 3;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const customerDocId = String(body?.customerDocId || "").trim();
    if (!customerDocId) {
      return NextResponse.json({ error: "Customer ID is required." }, { status: 400 });
    }

    const rawToken = extractCustomerToken(req, body?.actionToken);
    const verifiedToken = verifyCustomerToken(rawToken, customerDocId, ["portal", "action"]);
    if (!verifiedToken) {
      if (rawToken) {
        await logSystemEvent({
          level: "warn",
          category: "security",
          source: "/api/customer/retrack",
          message: `Invalid retrack session token for customerDocId="${customerDocId}"`,
          customerId: customerDocId,
        });
      }
      return NextResponse.json(
        { error: "Session expired or invalid. Please reload the customer portal and try again." },
        { status: 401 }
      );
    }

    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`retrack_ip:${ip}`, 15, 60 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: "Too many box refresh requests. Please wait before trying again." },
        { status: 429 }
      );
    }

    const adminDb = getAdminDb();
    const custRef = adminDb.collection("customers").doc(customerDocId);
    const custSnap = await custRef.get();
    if (!custSnap.exists) {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }

    const custData = custSnap.data() || {};
    const stbId = String(custData.stbId || "").trim();
    const adminId = String(custData.adminId || custData.userId || "");
    if (!stbId || !adminId) {
      return NextResponse.json(
        { error: "Self box refresh is not available for this account." },
        { status: 400 }
      );
    }

    const rawLogs = Array.isArray(custData.selfRetrackTimestamps)
      ? custData.selfRetrackTimestamps.map(Number)
      : [];
    const nowMs = Date.now();
    const limit = checkRetrackRateLimit(rawLogs, nowMs);
    if (!limit.allowed) {
      return NextResponse.json({ error: limit.reason }, { status: 429 });
    }

    const nxtSnap = await adminDb.collection("tenant_nxt_configs").doc(adminId).get();
    const nxtData = nxtSnap.data();
    if (!nxtSnap.exists || !nxtData?.encryptedCreds || nxtData?.enabled === false) {
      return NextResponse.json(
        { error: "Operator has not enabled self box refresh yet. Please call helpline." },
        { status: 400 }
      );
    }

    const creds = decryptNxtCredentials(String(nxtData.encryptedCreds));
    const res = await nxtServerRetrackStb({
      username: creds.username,
      password: creds.password,
      stbOrVcNumber: stbId,
    });

    if (!res.isSuccess) {
      return NextResponse.json({ error: res.message }, { status: 502 });
    }

    const updatedLogs = [...limit.recent24h, nowMs].slice(-MAX_RETRACKS_PER_DAY);
    await custRef
      .update({
        selfRetrackTimestamps: updatedLogs,
        updatedAt: AdminTimestamp.now(),
      })
      .catch(() => {});

    return NextResponse.json({
      success: true,
      message: res.message,
      remainingToday: MAX_RETRACKS_PER_DAY - updatedLogs.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to refresh box signal." },
      { status: 500 }
    );
  }
}
