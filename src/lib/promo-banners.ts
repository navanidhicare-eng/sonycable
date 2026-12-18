import { z } from "zod";

export interface PromoBannerItem {
  id: string;
  title?: string;
  imageUrl: string;
  targetUrl?: string;
  active: boolean;
}

export type PromoBannerPosition = "top" | "bottom";

export interface CustomerPromoConfig {
  enabled: boolean;
  tickerText: string;
  autoSlideSec: number;
  bannerPosition: PromoBannerPosition;
  banners: PromoBannerItem[];
}

export const DEFAULT_CUSTOMER_PROMO_CONFIG: CustomerPromoConfig = {
  enabled: false,
  tickerText: "",
  autoSlideSec: 4,
  bannerPosition: "top",
  banners: [],
};

export function isValidPromoImageUrl(raw: string): boolean {
  const trimmed = String(raw || "").trim();
  if (!trimmed || trimmed.length > 1000) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return Boolean(parsed.hostname);
    if (parsed.protocol === "http:") {
      return parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    }
    return false;
  } catch {
    return false;
  }
}

export function isValidPromoTargetUrl(raw: string): boolean {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return true;
  if (trimmed.length > 1000) return false;
  if (/^tel:\+?[0-9\-\s]{6,20}$/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const promoBannerItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().max(80).optional().default(""),
  imageUrl: z
    .string()
    .trim()
    .refine(isValidPromoImageUrl, "Enter a valid HTTPS Image URL."),
  targetUrl: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine(isValidPromoTargetUrl, "Click link must be https://, http://, or tel:..."),
  active: z.boolean().optional().default(true),
});

export const customerPromoConfigSchema = z.object({
  enabled: z.boolean(),
  tickerText: z.string().trim().max(240).optional().default(""),
  autoSlideSec: z.number().int().min(3).max(15).optional().default(4),
  bannerPosition: z.enum(["top", "bottom"]).optional().default("top"),
  banners: z.array(promoBannerItemSchema).max(10),
});

export function normalizePromoConfig(raw: any): CustomerPromoConfig {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_CUSTOMER_PROMO_CONFIG };
  const bannersRaw = Array.isArray(raw.banners) ? raw.banners : [];
  const banners: PromoBannerItem[] = [];
  for (const item of bannersRaw) {
    const parsed = promoBannerItemSchema.safeParse(item);
    if (parsed.success) {
      banners.push(parsed.data);
    }
  }
  const sec = Number(raw.autoSlideSec ?? 4);
  return {
    enabled: Boolean(raw.enabled),
    tickerText: String(raw.tickerText || "").trim().slice(0, 240),
    autoSlideSec: Number.isFinite(sec) ? Math.min(15, Math.max(3, Math.round(sec))) : 4,
    bannerPosition: raw.bannerPosition === "bottom" ? "bottom" : "top",
    banners: banners.slice(0, 10),
  };
}

export function getPublicPromoPayload(config: CustomerPromoConfig): CustomerPromoConfig {
  if (!config.enabled) {
    return {
      enabled: false,
      tickerText: "",
      autoSlideSec: config.autoSlideSec,
      bannerPosition: config.bannerPosition,
      banners: [],
    };
  }
  return {
    enabled: true,
    tickerText: config.tickerText,
    autoSlideSec: config.autoSlideSec,
    bannerPosition: config.bannerPosition,
    banners: config.banners.filter((b) => b.active),
  };
}
