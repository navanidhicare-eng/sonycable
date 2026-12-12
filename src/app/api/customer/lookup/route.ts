import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { collection, getDocs, limit, query, where } from "firebase/firestore";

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

    const snap = await getDocs(
      query(collection(db, "customers"), where("customerId", "==", customerId), limit(5))
    );

    if (snap.empty) {
      return NextResponse.json({ error: "Customer not found. Check your ID." }, { status: 404 });
    }

    const matched = snap.docs.find((d) => {
      const custMobile = cleanDigits(String(d.data()?.mobile || ""));
      if (!custMobile) return false;
      return custMobile === mobile || (mobile.length >= 10 && custMobile.endsWith(mobile.slice(-10))) || custMobile.endsWith(mobile);
    });

    if (!matched) {
      return NextResponse.json(
        { error: "Mobile number does not match this Customer ID." },
        { status: 401 }
      );
    }

    return NextResponse.json({
      success: true,
      customerDocId: matched.id,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Lookup failed." },
      { status: 500 }
    );
  }
}
