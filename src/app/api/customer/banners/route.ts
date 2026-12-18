import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import {
  DEFAULT_CUSTOMER_PROMO_CONFIG,
  getPublicPromoPayload,
  normalizePromoConfig,
} from "@/lib/promo-banners";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const snap = await getAdminDb()
      .collection("settings")
      .doc("customer_promo_config")
      .get();

    const normalized = snap.exists
      ? normalizePromoConfig(snap.data())
      : { ...DEFAULT_CUSTOMER_PROMO_CONFIG };
    const publicPayload = getPublicPromoPayload(normalized);

    return NextResponse.json(publicPayload, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
      },
    });
  } catch {
    return NextResponse.json(DEFAULT_CUSTOMER_PROMO_CONFIG);
  }
}
