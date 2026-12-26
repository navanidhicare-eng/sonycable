import { NextRequest, NextResponse } from "next/server";
import {
  attachCustomerSessionCookie,
  extractCustomerToken,
  isHighEntropyDocId,
  signCustomerToken,
  verifyCustomerToken,
} from "@/lib/crypto/customer-token";
import { getAdminDb } from "@/lib/firebase-admin";
import { evaluateNxtRenewalEligibility } from "@/lib/nxt/renewal-eligibility";
import {
  CustomerPlatformFeeConfig,
  DEFAULT_CUSTOMER_PLATFORM_FEE,
  normalizeCustomerPlatformFee,
} from "@/lib/payments/commission-engine";
import { logSystemEvent } from "@/lib/system-logger";

type PortalPackageDto = {
  id: string;
  name: string;
  price: number;
  description: string;
  isHd: boolean;
};

type CachedTenantPortalMeta = {
  businessName: string;
  helpline: string;
  packages: PortalPackageDto[];
  customerPlatformFee: CustomerPlatformFeeConfig;
  expiresAt: number;
};

const PORTAL_TENANT_CACHE_TTL_MS = 60_000;
const portalTenantCache = new Map<string, CachedTenantPortalMeta>();

function toIsoDate(val: any): string | null {
  if (!val) return null;
  if (typeof val.toDate === "function") return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "string") {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id")?.trim() || "";
    if (!id || id.length > 128) {
      return NextResponse.json({ error: "Customer ID is required." }, { status: 400 });
    }

    const rawToken = extractCustomerToken(req);
    const verifiedToken = verifyCustomerToken(rawToken, id, ["portal", "action"]);

    if (!verifiedToken && !isHighEntropyDocId(id)) {
      if (rawToken) {
        await logSystemEvent({
          level: "warn",
          category: "security",
          source: "/api/customer/portal",
          message: `Invalid or tampered customer token for id="${id}"`,
          customerId: id,
        });
      }
      return NextResponse.json(
        {
          error: "Verification required. Please sign in with your Customer ID and registered mobile number.",
          requiresVerification: true,
        },
        { status: 401 }
      );
    }

    const adminDb = getAdminDb();
    const docSnap = await adminDb.collection("customers").doc(id).get();

    if (!docSnap.exists) {
      return NextResponse.json(
        { error: "Subscriber account not found. Please contact our helpline." },
        { status: 404 }
      );
    }

    const data = docSnap.data() || {};
    const adminId = String(data.adminId || data.userId || "");
    const customerType = String(data.customerType || "CABLE").toUpperCase();
    const stbId = String(data.stbId || "").trim();

    let businessName = "";
    let helpline = "";
    let packages: PortalPackageDto[] = [];
    let customerPlatformFee: CustomerPlatformFeeConfig = { ...DEFAULT_CUSTOMER_PLATFORM_FEE };

    if (adminId) {
      const includeCablePackages = Boolean(stbId && customerType !== "DTH");
      const cacheKey = `${adminId}:${includeCablePackages ? "cable" : "basic"}`;
      const now = Date.now();
      const cached = portalTenantCache.get(cacheKey);

      if (cached && cached.expiresAt > now) {
        businessName = cached.businessName;
        helpline = cached.helpline;
        packages = cached.packages;
        customerPlatformFee = cached.customerPlatformFee;
      } else {
        const [tenantSnap, pkgSnap] = await Promise.all([
          adminDb.collection("tenants").doc(adminId).get().catch(() => null),
          includeCablePackages
            ? adminDb
                .collection("packages")
                .where("operatorUid", "==", adminId)
                .get()
                .catch(() => null)
            : Promise.resolve(null),
        ]);

        if (tenantSnap?.exists) {
          const tData = tenantSnap.data() || {};
          if (tData.businessName) businessName = String(tData.businessName);
          if (tData.helpline) helpline = String(tData.helpline);
          customerPlatformFee = normalizeCustomerPlatformFee(tData.customerPlatformFee);
        }

        if (pkgSnap) {
          for (const d of pkgSnap.docs) {
            const pd = d.data() || {};
            const nxtList = Array.isArray(pd.nxtPlans) ? pd.nxtPlans : [];
            const type = String(pd.packageType || pd.type || "CABLE").toUpperCase();
            if (type !== "CABLE" || nxtList.length === 0) continue;
            const name = String(pd.packageName || pd.name || "Cable Pack");
            const price = Number(pd.packageAmount ?? pd.price ?? 0);
            if (!Number.isFinite(price) || price <= 0) continue;
            packages.push({
              id: d.id,
              name,
              price,
              description: String(pd.description || ""),
              isHd: name.toUpperCase().includes("HD"),
            });
          }
        }

        if (tenantSnap || pkgSnap) {
          if (portalTenantCache.size >= 500) {
            const oldestKey = portalTenantCache.keys().next().value;
            if (oldestKey) portalTenantCache.delete(oldestKey);
          }
          portalTenantCache.set(cacheKey, {
            businessName,
            helpline,
            packages,
            customerPlatformFee,
            expiresAt: now + PORTAL_TENANT_CACHE_TTL_MS,
          });
        }
      }
    }

    const portalSessionToken = signCustomerToken(docSnap.id, "portal");
    const actionToken = signCustomerToken(docSnap.id, "action");
    const nxtRenewal = evaluateNxtRenewalEligibility({
      customerType,
      stbId,
      lastRechargeDate: data.lastRechargeDate,
      expiryDate: data.expiryDate,
    });

    const res = NextResponse.json({
      customer: {
        id: docSnap.id,
        name: String(data.name || "Subscriber"),
        customerId: String(data.customerId || id),
        mobile: "", // Do not expose mobile PII on public lookup
        stbId,
        packageName: String(data.packageName || data.plan || "").trim(),
        customerType,
        balanceAmount: Number(data.balanceAmount ?? 0),
        expiryDate: toIsoDate(data.expiryDate),
        lastRechargeDate: toIsoDate(data.lastRechargeDate),
        adminId,
      },
      businessName,
      helpline,
      packages,
      customerPlatformFee,
      nxtRenewal,
      actionToken,
    });
    return attachCustomerSessionCookie(res, portalSessionToken);
  } catch (err: any) {
    console.error("customer/portal error:", err);
    return NextResponse.json(
      { error: err?.message || "Unable to reach billing servers." },
      { status: 500 }
    );
  }
}
