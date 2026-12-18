"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Megaphone } from "lucide-react";
import {
  CustomerPromoConfig,
  DEFAULT_CUSTOMER_PROMO_CONFIG,
  isValidPromoImageUrl,
  isValidPromoTargetUrl,
} from "@/lib/promo-banners";

// Shared per-page-load fetch cache so ticker + carousel don't double-fetch
let cachedPromise: Promise<CustomerPromoConfig> | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 10_000;

function fetchCustomerBannersOnce(): Promise<CustomerPromoConfig> {
  const now = Date.now();
  if (!cachedPromise || now - cachedAt > CACHE_TTL_MS) {
    cachedAt = now;
    const nextPromise: Promise<CustomerPromoConfig> = fetch("/api/customer/banners", {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : DEFAULT_CUSTOMER_PROMO_CONFIG))
      .then((data): CustomerPromoConfig => ({
        enabled: Boolean(data?.enabled),
        tickerText: String(data?.tickerText || ""),
        autoSlideSec: Number(data?.autoSlideSec || 4),
        bannerPosition: data?.bannerPosition === "bottom" ? "bottom" : "top",
        banners: Array.isArray(data?.banners) ? data.banners : [],
      }))
      .catch(() => ({ ...DEFAULT_CUSTOMER_PROMO_CONFIG }));
    cachedPromise = nextPromise;
    return nextPromise;
  }
  return cachedPromise;
}

export function CustomerPromoBanner({
  mode,
  position,
}: {
  mode: "ticker" | "carousel";
  position?: "top" | "bottom";
}) {
  const [config, setConfig] = useState<CustomerPromoConfig | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchCustomerBannersOnce().then((res) => {
      if (!cancelled) setConfig(res);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleBanners = useMemo(() => {
    if (!config?.enabled) return [];
    return config.banners.filter(
      (b) => b.active && isValidPromoImageUrl(b.imageUrl) && !brokenIds[b.id]
    );
  }, [config, brokenIds]);

  const safeIndex =
    visibleBanners.length > 0 ? activeIndex % visibleBanners.length : 0;

  const activePosition = config?.bannerPosition || "top";
  const shouldRenderCarousel =
    mode === "carousel" && (!position || activePosition === position);

  useEffect(() => {
    if (
      !shouldRenderCarousel ||
      paused ||
      visibleBanners.length <= 1 ||
      !config
    ) {
      return;
    }
    const intervalMs = Math.min(15, Math.max(3, config.autoSlideSec || 4)) * 1000;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % visibleBanners.length);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [shouldRenderCarousel, paused, visibleBanners.length, config]);

  if (!config?.enabled) return null;

  if (mode === "ticker") {
    const text = config.tickerText.trim();
    if (!text) return null;

    const durationSec = Math.max(14, Math.min(35, Math.round(text.length * 0.16)));

    return (
      <div className="bg-gradient-to-r from-indigo-600 via-blue-600 to-indigo-600 text-white rounded-xl px-2.5 py-2 shadow-sm overflow-hidden flex items-center gap-2 border border-indigo-500/30">
        <span className="inline-flex items-center gap-1 bg-white/15 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider shrink-0">
          <Megaphone className="w-3 h-3" />
          Notice
        </span>
        <div className="relative flex-1 overflow-hidden">
          <div
            className="ck-promo-marquee-track flex w-max whitespace-nowrap text-xs font-medium tracking-wide"
            style={{ animationDuration: `${durationSec}s` }}
          >
            <span className="pr-12">{text}</span>
            <span className="pr-12" aria-hidden="true">
              {text}
            </span>
          </div>
        </div>
        <style>{`
          .ck-promo-marquee-track {
            animation-name: ckPromoMarquee;
            animation-timing-function: linear;
            animation-iteration-count: infinite;
          }
          .ck-promo-marquee-track:hover {
            animation-play-state: paused;
          }
          @keyframes ckPromoMarquee {
            0% {
              transform: translateX(0%);
            }
            100% {
              transform: translateX(-50%);
            }
          }
        `}</style>
      </div>
    );
  }

  // mode === "carousel"
  if (!shouldRenderCarousel || visibleBanners.length === 0) return null;

  return (
    <section
      aria-label="Promotions and Offers"
      className="relative rounded-2xl overflow-hidden border border-slate-200/80 bg-white shadow-sm"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setPaused(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setPaused(false);
      }}
      onTouchStart={(e) => {
        touchStartXRef.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartXRef.current === null || visibleBanners.length <= 1) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
        const deltaX = endX - touchStartXRef.current;
        touchStartXRef.current = null;
        if (Math.abs(deltaX) > 40) {
          setActiveIndex((prev) =>
            deltaX < 0
              ? (prev + 1) % visibleBanners.length
              : (prev - 1 + visibleBanners.length) % visibleBanners.length
          );
        }
      }}
      onTouchCancel={() => {
        touchStartXRef.current = null;
      }}
    >
      <div
        className="flex transition-transform duration-500 ease-out"
        style={{ transform: `translateX(-${safeIndex * 100}%)` }}
      >
        {visibleBanners.map((banner) => {
          const hasValidTarget =
            Boolean(banner.targetUrl) && isValidPromoTargetUrl(banner.targetUrl || "");
          const isTelTarget = /^tel:/i.test((banner.targetUrl || "").trim());

          const slideContent = (
            <div className="relative w-full aspect-[16/7] bg-slate-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={banner.imageUrl}
                alt={banner.title || "Special Offer"}
                className="w-full h-full object-cover"
                onError={() =>
                  setBrokenIds((prev) => ({
                    ...prev,
                    [banner.id]: true,
                  }))
                }
              />
              <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/60 via-black/20 to-transparent pointer-events-none" />
              {banner.title && (
                <div className="absolute bottom-2.5 left-3 right-12 pointer-events-none">
                  <p className="text-xs font-bold text-white drop-shadow truncate">
                    {banner.title}
                  </p>
                </div>
              )}
              <span className="absolute top-2 right-2 text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-black/45 text-white/90 backdrop-blur-sm pointer-events-none">
                Featured
              </span>
            </div>
          );

          return (
            <div key={banner.id} className="w-full shrink-0">
              {hasValidTarget ? (
                <a
                  href={banner.targetUrl}
                  target={isTelTarget ? undefined : "_blank"}
                  rel={isTelTarget ? undefined : "noopener noreferrer"}
                  className="block focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {slideContent}
                </a>
              ) : (
                slideContent
              )}
            </div>
          );
        })}
      </div>

      {visibleBanners.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous banner"
            onClick={() =>
              setActiveIndex(
                (prev) => (prev - 1 + visibleBanners.length) % visibleBanners.length
              )
            }
            className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center backdrop-blur-sm transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Next banner"
            onClick={() =>
              setActiveIndex((prev) => (prev + 1) % visibleBanners.length)
            }
            className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center backdrop-blur-sm transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <div className="absolute bottom-2.5 right-3 flex items-center gap-1">
            {visibleBanners.map((b, idx) => (
              <button
                key={b.id}
                type="button"
                aria-label={`Slide ${idx + 1}`}
                onClick={() => setActiveIndex(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  idx === safeIndex ? "w-4 bg-white" : "w-1.5 bg-white/55"
                }`}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
