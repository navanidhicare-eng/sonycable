import { NextRequest, NextResponse } from "next/server";
import { attachCustomerSessionCookie, signCustomerToken } from "@/lib/crypto/customer-token";
import { getAdminDb } from "@/lib/firebase-admin";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logSystemEvent } from "@/lib/system-logger";

function cleanDigits(val: string): string {
  return val.replace(/\D/g, "");
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const customerId = String(body?.customerId || "").trim();
    const mobile = cleanDigits(String(body?.mobile || ""));

    if (!customerId || mobile.length < 4) {
      return NextResponse.json(
        { error: "Enter your Customer ID and registered Mobile number." },
        { status: 400 }
      );
    }

    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`lookup_ip:${ip}`, 20, 15 * 60 * 1000);
    const idLimit = checkRateLimit(`lookup_cust:${ip}:${customerId}`, 6, 15 * 60 * 1000);
    if (!ipLimit.allowed || !idLimit.allowed) {
      await logSystemEvent({
        level: "warn",
        category: "security",
        source: "/api/customer/lookup",
        message: `Rate limit exceeded for customer lookup (customerId=${customerId})`,
        metadata: { ip, customerId },
      });
      return NextResponse.json(
        { error: "Too many lookup attempts. Please try again in 15 minutes." },
        { status: 429 }
      );
    }

    const adminDb = getAdminDb();
    const snap = await adminDb
      .collection("customers")
      .where("customerId", "==", customerId)
      .limit(5)
      .get();

    if (snap.empty) {
      return NextResponse.json({ error: "Customer not found. Check your ID." }, { status: 404 });
    }

    const matched = snap.docs.find((d) => {
      const custMobile = cleanDigits(String(d.data()?.mobile || ""));
      if (!custMobile) return false;
      return (
        custMobile === mobile ||
        (mobile.length >= 10 && custMobile.endsWith(mobile.slice(-10))) ||
        custMobile.endsWith(mobile)
      );
    });

    if (!matched) {
      return NextResponse.json(
        { error: "Mobile number does not match this Customer ID." },
        { status: 401 }
      );
    }

    const accessToken = signCustomerToken(matched.id, "portal");
    const res = NextResponse.json({
      success: true,
      customerDocId: matched.id,
      accessToken,
    });
    return attachCustomerSessionCookie(res, accessToken);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Lookup failed." },
      { status: 500 }
    );
  }
}
