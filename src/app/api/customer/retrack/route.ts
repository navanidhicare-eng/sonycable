import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { doc, getDoc, Timestamp, updateDoc } from "firebase/firestore";
import { decryptNxtCredentials } from "@/lib/crypto/nxt-cipher";
import { nxtServerRetrackStb } from "@/lib/nxt/server-client";

const MAX_RETRACKS_PER_DAY = 3;
const COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export function checkRetrackRateLimit(timestamps: number[], nowMs = Date.now()): {
  allowed: boolean;
  reason?: string;
  recent24h: number[];
} {
  const recent24h = timestamps
    .filter((t) => Number.isFinite(t) && nowMs - t < ONE_DAY_MS)
    .sort((a, b) => a - b);

  if (recent24h.length >= MAX_RETRACKS_PER_DAY) {
    return {
      allowed: false,
      reason: `Daily box refresh limit (${MAX_RETRACKS_PER_DAY}/day) reached. Please contact helpline.`,
      recent24h,
    };
  }

  const last = recent24h[recent24h.length - 1];
  if (last && nowMs - last < COOLDOWN_MS) {
    const minsLeft = Math.ceil((COOLDOWN_MS - (nowMs - last)) / 60000);
    return {
      allowed: false,
      reason: `Box was recently refreshed. Please wait ${minsLeft} minute(s) before trying again.`,
      recent24h,
    };
  }

  return { allowed: true, recent24h };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const customerDocId = String(body?.customerDocId || "").trim();
    if (!customerDocId) {
      return NextResponse.json({ error: "Customer ID is required." }, { status: 400 });
    }

    const custRef = doc(db, "customers", customerDocId);
    const custSnap = await getDoc(custRef);
    if (!custSnap.exists()) {
      return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    }

    const custData = custSnap.data();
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

    const nxtSnap = await getDoc(doc(db, "tenant_nxt_configs", adminId));
    if (!nxtSnap.exists() || !nxtSnap.data()?.encryptedCreds || nxtSnap.data()?.enabled === false) {
      return NextResponse.json(
        { error: "Operator has not enabled self box refresh yet. Please call helpline." },
        { status: 400 }
      );
    }

    const creds = decryptNxtCredentials(String(nxtSnap.data().encryptedCreds));
    const res = await nxtServerRetrackStb({
      username: creds.username,
      password: creds.password,
      stbOrVcNumber: stbId,
    });

    if (!res.isSuccess) {
      return NextResponse.json({ error: res.message }, { status: 502 });
    }

    const updatedLogs = [...limit.recent24h, nowMs].slice(-MAX_RETRACKS_PER_DAY);
    await updateDoc(custRef, {
      selfRetrackTimestamps: updatedLogs,
      updatedAt: Timestamp.now(),
    }).catch(() => {});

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
