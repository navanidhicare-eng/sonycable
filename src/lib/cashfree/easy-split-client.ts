import crypto from "crypto";
import { z } from "zod";
import { PaymentValidationError } from "@/lib/payments/types";

export const onboardVendorSchema = z.object({
  operatorId: z.string().trim().max(128).optional(),
  name: z.string().trim().min(2, "Business or operator name is required.").max(100),
  email: z.string().trim().email("Enter a valid email address.").max(254),
  phone: z
    .string()
    .transform((v) => v.replace(/\D/g, "").slice(-10))
    .refine((v) => /^[6-9]\d{9}$/.test(v), "Enter a valid 10-digit Indian mobile number."),
  accountNumber: z
    .string()
    .transform((v) => v.replace(/\s+/g, ""))
    .refine((v) => /^\d{9,18}$/.test(v), "Bank account number must be 9 to 18 digits."),
  accountHolder: z
    .string()
    .trim()
    .min(2, "Account holder name is required.")
    .max(100),
  ifsc: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), "Enter a valid 11-character IFSC code (e.g. HDFC0001234)."),
  pan: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v), "Enter a valid 10-character PAN number (e.g. ABCDE1234F)."),
  accountType: z.enum(["INDIVIDUAL", "BUSINESS"]).optional().default("INDIVIDUAL"),
});

export function validateOnboardVendorInput(raw: unknown) {
  return onboardVendorSchema.safeParse(raw);
}

export const DEFAULT_CASHFREE_API_VERSION = "2023-08-01";

export type VendorKycStatus =
  | "NOT_ONBOARDED"
  | "IN_PROGRESS"
  | "ACTIVE"
  | "ACTION_REQUIRED"
  | "BLOCKED";

export interface EasySplitConfig {
  appId: string;
  secretKey: string;
  environment: "sandbox" | "production";
  baseUrl: string;
  apiVersion: string;
}

export interface CreateVendorInput {
  vendorId: string;
  name: string;
  email: string;
  phone: string;
  accountNumber: string;
  accountHolder: string;
  ifsc: string;
  pan: string;
  accountType?: "INDIVIDUAL" | "BUSINESS";
  businessType?: string;
}

export interface UpdateVendorBankInput {
  name?: string;
  email?: string;
  phone?: string;
  accountNumber: string;
  accountHolder: string;
  ifsc: string;
  pan?: string;
  accountType?: "INDIVIDUAL" | "BUSINESS";
}

export interface CashfreeVendorResponse {
  vendor_id: string;
  status: string;
  name?: string;
  email?: string;
  phone?: string;
  verify_account?: boolean;
  dashboard_access?: boolean;
  schedule_option?: number;
  bank?: {
    account_number?: string;
    account_holder?: string;
    ifsc?: string;
  };
  kyc_details?: {
    pan?: string;
    account_type?: string;
    business_type?: string;
  };
  related_docs?: Array<{
    doc_name?: string;
    doc_value?: string;
    status?: string;
    remarks?: string;
  }>;
  remarks?: string;
}

export function getMasterCashfreeConfig(): EasySplitConfig {
  const appId = (process.env.CASHFREE_APP_ID ?? "").trim();
  const secretKey = (process.env.CASHFREE_SECRET_KEY ?? "").trim();
  const envRaw = (process.env.CASHFREE_ENV ?? "sandbox").trim().toLowerCase();
  const apiVersion =
    (process.env.CASHFREE_API_VERSION ?? "").trim() || DEFAULT_CASHFREE_API_VERSION;

  const environment: "sandbox" | "production" = appId.startsWith("TEST")
    ? "sandbox"
    : envRaw === "production" || envRaw === "prod"
      ? "production"
      : "sandbox";

  if (!appId || !secretKey) {
    throw new PaymentValidationError(
      "Master Cashfree credentials (CASHFREE_APP_ID / CASHFREE_SECRET_KEY) are not configured on the server.",
      500
    );
  }

  if (environment === "sandbox" && secretKey.startsWith("cfsk_ma_prod_")) {
    throw new PaymentValidationError(
      "Live Production Cashfree keys detected, but CASHFREE_ENV=sandbox. Set CASHFREE_ENV=production in your env file and restart the server.",
      500
    );
  }

  const baseUrl =
    environment === "production"
      ? "https://api.cashfree.com/pg"
      : "https://sandbox.cashfree.com/pg";

  return { appId, secretKey, environment, baseUrl, apiVersion };
}

function buildEasySplitHeaders(cfg: EasySplitConfig): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    "x-api-version": cfg.apiVersion,
    "x-client-id": cfg.appId,
    "x-client-secret": cfg.secretKey,
    "x-request-id": crypto.randomUUID(),
  };
}

/**
 * Generates a deterministic, Cashfree-safe vendor_id from an operator's tenant adminId.
 */
export function buildCashfreeVendorId(operatorId: string): string {
  const clean = operatorId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 42);
  if (!clean) {
    throw new PaymentValidationError("Invalid operator ID for vendor registration.", 400);
  }
  return `ck_${clean}`;
}

export function normalizeVendorKycStatus(rawStatus: unknown): VendorKycStatus {
  const s = String(rawStatus || "").trim().toUpperCase();
  if (s === "ACTIVE") return "ACTIVE";
  if (
    s === "IN_BENE_CREATION" ||
    s === "IN_KYC_REVIEW" ||
    s === "IN_BANK_VALIDATION" ||
    s === "IN_PROGRESS" ||
    s === "PENDING" ||
    s === "UNDER_REVIEW"
  ) {
    return "IN_PROGRESS";
  }
  if (s === "BLOCKED" || s === "SUSPENDED" || s === "TERMINATED") return "BLOCKED";
  if (
    s === "ACTION_REQUIRED" ||
    s === "BANK_VALIDATION_FAILED" ||
    s === "BENE_CREATION_FAILED" ||
    s === "REJECTED" ||
    s === "FAILED" ||
    s.endsWith("_FAILED")
  ) {
    return "ACTION_REQUIRED";
  }
  return "IN_PROGRESS";
}

export function extractVendorRemarks(cfVendor: CashfreeVendorResponse): string {
  const parts: string[] = [];
  if (cfVendor.remarks && String(cfVendor.remarks).trim()) {
    parts.push(String(cfVendor.remarks).trim());
  }
  if (Array.isArray(cfVendor.related_docs)) {
    for (const d of cfVendor.related_docs) {
      if (d?.remarks && String(d.remarks).trim()) {
        parts.push(`${d.doc_name || "KYC"}: ${String(d.remarks).trim()}`);
      }
    }
  }
  return parts.join(" • ");
}

export function maskBankAccount(accountNumber: string): string {
  const clean = accountNumber.replace(/\s+/g, "");
  if (clean.length <= 4) return "••••";
  return `${"•".repeat(Math.min(8, clean.length - 4))}${clean.slice(-4)}`;
}

export function maskPanNumber(pan: string): string {
  const clean = pan.trim().toUpperCase();
  if (clean.length !== 10) return "••••••••••";
  return `${clean.slice(0, 2)}••••••${clean.slice(-2)}`;
}

async function parseCashfreeJson(res: Response): Promise<any> {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { message: text || `HTTP ${res.status}` };
  }
}

/**
 * Registers an operator as a Cashfree Easy Split Vendor with penny-drop verification
 * and dashboard_access disabled so payouts remain locked to CableKhata.
 */
export async function createEasySplitVendor(
  input: CreateVendorInput
): Promise<CashfreeVendorResponse> {
  const cfg = getMasterCashfreeConfig();

  const envSchedule = Number(process.env.CASHFREE_SPLIT_SCHEDULE_OPTION || "");
  const payload: Record<string, any> = {
    vendor_id: input.vendorId,
    status: "ACTIVE",
    name: input.name.trim().slice(0, 100),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.replace(/\D/g, "").slice(-10),
    verify_account: cfg.environment === "production",
    dashboard_access: false,
    ...(Number.isInteger(envSchedule) && envSchedule > 0 ? { schedule_option: envSchedule } : {}),
    bank: {
      account_number: input.accountNumber.replace(/\s+/g, ""),
      account_holder: input.accountHolder.trim().slice(0, 100),
      ifsc: input.ifsc.trim().toUpperCase(),
    },
    kyc_details: {
      account_type: input.accountType || "INDIVIDUAL",
      business_type: input.businessType || "Telecom",
      pan: input.pan.trim().toUpperCase(),
    },
  };

  const res = await fetch(`${cfg.baseUrl}/easy-split/vendors`, {
    method: "POST",
    headers: buildEasySplitHeaders(cfg),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });

  const data = await parseCashfreeJson(res);
  if (!res.ok) {
    const status = res.status === 401 || res.status === 403 ? 502 : res.status >= 400 && res.status < 500 ? res.status : 502;
    throw new PaymentValidationError(
      data?.message || data?.error || `Cashfree vendor onboarding failed (${res.status}).`,
      status
    );
  }

  return data as CashfreeVendorResponse;
}

/**
 * Fetches live Easy Split Vendor status and KYC details from Cashfree.
 */
export async function getEasySplitVendor(vendorId: string): Promise<CashfreeVendorResponse> {
  const cfg = getMasterCashfreeConfig();
  const res = await fetch(
    `${cfg.baseUrl}/easy-split/vendors/${encodeURIComponent(vendorId)}`,
    {
      method: "GET",
      headers: buildEasySplitHeaders(cfg),
      signal: AbortSignal.timeout(15000),
    }
  );
  const data = await parseCashfreeJson(res);
  if (!res.ok) {
    throw new PaymentValidationError(
      data?.message || `Failed to fetch Cashfree vendor status (${res.status}).`,
      res.status === 404 ? 404 : 502
    );
  }
  return data as CashfreeVendorResponse;
}

/**
 * Updates bank settlement details on an existing Easy Split Vendor (SuperAdmin-only after 2-step OTP lock).
 */
export async function updateEasySplitVendorBank(
  vendorId: string,
  input: UpdateVendorBankInput
): Promise<CashfreeVendorResponse> {
  const cfg = getMasterCashfreeConfig();
  const body: Record<string, any> = {
    verify_account: cfg.environment === "production",
    dashboard_access: false,
    bank: {
      account_number: input.accountNumber.replace(/\s+/g, ""),
      account_holder: input.accountHolder.trim().slice(0, 100),
      ifsc: input.ifsc.trim().toUpperCase(),
    },
  };
  if (input.name) body.name = input.name.trim().slice(0, 100);
  if (input.email) body.email = input.email.trim().toLowerCase();
  if (input.phone) body.phone = input.phone.replace(/\D/g, "").slice(-10);
  if (input.pan) {
    body.kyc_details = {
      account_type: input.accountType || "INDIVIDUAL",
      business_type: "Telecom",
      pan: input.pan.trim().toUpperCase(),
    };
  }

  const res = await fetch(
    `${cfg.baseUrl}/easy-split/vendors/${encodeURIComponent(vendorId)}`,
    {
      method: "PATCH",
      headers: buildEasySplitHeaders(cfg),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    }
  );
  const data = await parseCashfreeJson(res);
  if (!res.ok) {
    throw new PaymentValidationError(
      data?.message || `Cashfree vendor bank update failed (${res.status}).`,
      res.status >= 400 && res.status < 500 ? res.status : 502
    );
  }
  return data as CashfreeVendorResponse;
}

export interface CreateSplitOrderInput {
  orderId: string;
  amountInRupees: number;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerDocId: string;
  customerCode: string;
  returnUrl: string;
  vendorId: string;
  operatorShare: number;
}

export interface CreateSplitOrderResult {
  orderId: string;
  paymentSessionId: string;
  environment: "sandbox" | "production";
  amountInRupees: number;
}

function sanitizeCashfreePhone(rawPhone: string): string {
  const digits = (rawPhone || "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return "9999999999";
}

export function ensureCashfreeReturnUrl(
  rawUrl: string,
  environment: "sandbox" | "production"
): string {
  const trimmed = String(rawUrl || "").trim();
  if (environment !== "production") return trimmed;
  if (trimmed.startsWith("https://")) return trimmed;

  const fallbackBase = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  const safeBase = fallbackBase.startsWith("https://")
    ? fallbackBase
    : "https://cablekhata.navanidhi.org";

  try {
    const parsed = new URL(trimmed);
    return `${safeBase}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return `${safeBase}/pay`;
  }
}

/**
 * Creates a Cashfree PG Order with `order_splits` routing `operatorShare` directly to the
 * operator's verified vendor account while retaining platform commission in master balance.
 * Supports all Cashfree-enabled payment methods (UPI, Cards, NetBanking, Wallets).
 */
export async function createCashfreeSplitOrder(
  input: CreateSplitOrderInput
): Promise<CreateSplitOrderResult> {
  const cfg = getMasterCashfreeConfig();
  const payload = {
    order_id: input.orderId,
    order_amount: input.amountInRupees,
    order_currency: "INR",
    customer_details: {
      customer_id: input.customerId.slice(0, 45) || "cust",
      customer_name: (input.customerName || "Customer").slice(0, 80),
      customer_phone: sanitizeCashfreePhone(input.customerPhone),
    },
    order_meta: {
      return_url: ensureCashfreeReturnUrl(input.returnUrl, cfg.environment),
    },
    order_splits: [
      {
        vendor_id: input.vendorId,
        amount: input.operatorShare,
        tags: {
          customerDocId: input.customerDocId,
          customerId: input.customerCode,
        },
      },
    ],
    order_tags: {
      customerDocId: input.customerDocId,
      customerId: input.customerCode,
      vendorId: input.vendorId,
    },
  };

  const res = await fetch(`${cfg.baseUrl}/orders`, {
    method: "POST",
    headers: buildEasySplitHeaders(cfg),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });

  const data = await parseCashfreeJson(res);
  if (!res.ok || !data?.payment_session_id) {
    const status = res.status === 401 || res.status === 403 ? 502 : res.status >= 400 && res.status < 500 ? res.status : 502;
    throw new PaymentValidationError(
      data?.message || data?.error || `Failed to create split order (${res.status}).`,
      status
    );
  }

  return {
    orderId: String(data.order_id || input.orderId),
    paymentSessionId: String(data.payment_session_id),
    environment: cfg.environment,
    amountInRupees: input.amountInRupees,
  };
}

/**
 * Fetches authoritative order status from Cashfree Master PG API.
 */
export async function getCashfreeMasterOrder(orderId: string): Promise<Record<string, any>> {
  const cfg = getMasterCashfreeConfig();
  const res = await fetch(
    `${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}`,
    {
      method: "GET",
      headers: buildEasySplitHeaders(cfg),
      signal: AbortSignal.timeout(15000),
    }
  );
  const data = await parseCashfreeJson(res);
  if (!res.ok || !data?.order_id) {
    throw new PaymentValidationError(
      data?.message || `Failed to fetch Cashfree order "${orderId}" (${res.status}).`,
      res.status === 404 ? 404 : 502
    );
  }
  return data;
}

/**
 * Fetches payment attempts for an order from Cashfree Master PG API.
 */
export async function getCashfreeMasterOrderPayments(orderId: string): Promise<Array<Record<string, any>>> {
  const cfg = getMasterCashfreeConfig();
  const res = await fetch(
    `${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}/payments`,
    {
      method: "GET",
      headers: buildEasySplitHeaders(cfg),
      signal: AbortSignal.timeout(15000),
    }
  );
  const data = await parseCashfreeJson(res);
  if (!res.ok) {
    throw new PaymentValidationError(
      data?.message || `Failed to fetch Cashfree order payments (${res.status}).`,
      502
    );
  }
  return Array.isArray(data) ? data : [];
}

export interface VendorBalanceSnapshot {
  vendorId: string;
  merchantUnsettled: number;
  vendorUnsettled: number;
}

/**
 * Fetches live unsettled/available split balances for a Cashfree Easy Split vendor.
 */
export async function getEasySplitVendorBalances(
  vendorId: string
): Promise<VendorBalanceSnapshot> {
  const cfg = getMasterCashfreeConfig();
  const res = await fetch(
    `${cfg.baseUrl}/easy-split/vendors/${encodeURIComponent(vendorId)}/balances`,
    {
      method: "GET",
      headers: buildEasySplitHeaders(cfg),
      signal: AbortSignal.timeout(15000),
    }
  );
  const data = await parseCashfreeJson(res);
  if (!res.ok) {
    throw new PaymentValidationError(
      data?.message || `Failed to fetch Cashfree vendor balances (${res.status}).`,
      res.status === 404 ? 404 : 502
    );
  }
  const merchantUnsettled = Number(data?.merchant_unsettled ?? 0);
  const vendorUnsettled = Number(data?.vendor_unsettled ?? 0);
  return {
    vendorId: String(data?.vendor_id || vendorId),
    merchantUnsettled: Number.isFinite(merchantUnsettled) ? merchantUnsettled : 0,
    vendorUnsettled: Number.isFinite(vendorUnsettled) ? vendorUnsettled : 0,
  };
}

/**
 * Fetches Easy Split breakdown and bank settlement status for a specific order ID.
 */
export async function getEasySplitOrderSplits(
  orderId: string
): Promise<Record<string, any> | null> {
  const cfg = getMasterCashfreeConfig();
  const res = await fetch(
    `${cfg.baseUrl}/easy-split/orders/${encodeURIComponent(orderId)}`,
    {
      method: "GET",
      headers: buildEasySplitHeaders(cfg),
      signal: AbortSignal.timeout(15000),
    }
  );
  if (res.status === 404) return null;
  const data = await parseCashfreeJson(res);
  if (!res.ok) {
    throw new PaymentValidationError(
      data?.message || `Failed to fetch Easy Split order status (${res.status}).`,
      502
    );
  }
  return data;
}
