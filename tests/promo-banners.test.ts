import assert from "node:assert/strict";
import test from "node:test";
import {
  customerPromoConfigSchema,
  DEFAULT_CUSTOMER_PROMO_CONFIG,
  getPublicPromoPayload,
  isValidPromoImageUrl,
  isValidPromoTargetUrl,
  normalizePromoConfig,
} from "../src/lib/promo-banners";

test("isValidPromoImageUrl allows https and localhost http, blocks XSS and insecure http", () => {
  assert.equal(isValidPromoImageUrl("https://cdn.example.com/banners/offer1.jpg"), true);
  assert.equal(isValidPromoImageUrl("http://localhost:9002/banner.png"), true);
  assert.equal(isValidPromoImageUrl("http://127.0.0.1:3000/banner.webp"), true);

  assert.equal(isValidPromoImageUrl("http://insecure-site.com/banner.jpg"), false);
  assert.equal(isValidPromoImageUrl("javascript:alert(1)"), false);
  assert.equal(isValidPromoImageUrl("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isValidPromoImageUrl(""), false);
  assert.equal(isValidPromoImageUrl("not-a-url"), false);
});

test("isValidPromoTargetUrl allows optional empty, https/http, and tel links, blocks XSS", () => {
  assert.equal(isValidPromoTargetUrl(""), true);
  assert.equal(isValidPromoTargetUrl("https://wa.me/919010737882"), true);
  assert.equal(isValidPromoTargetUrl("http://cablekhata.navanidhi.org/offers"), true);
  assert.equal(isValidPromoTargetUrl("tel:+919010737882"), true);
  assert.equal(isValidPromoTargetUrl("tel:9010737882"), true);

  assert.equal(isValidPromoTargetUrl("javascript:alert(document.cookie)"), false);
  assert.equal(isValidPromoTargetUrl("data:text/html,<script>alert(1)</script>"), false);
  assert.equal(isValidPromoTargetUrl("ftp://example.com/file"), false);
});

test("customerPromoConfigSchema validates config and rejects >10 banners or bad intervals", () => {
  const valid = customerPromoConfigSchema.safeParse({
    enabled: true,
    tickerText: "Pay before 5th for HD Pack!",
    autoSlideSec: 5,
    banners: [
      {
        id: "b1",
        title: "HD Upgrade",
        imageUrl: "https://cdn.example.com/hd.jpg",
        targetUrl: "tel:9010737882",
        active: true,
      },
    ],
  });
  assert.equal(valid.success, true);

  const tooMany = customerPromoConfigSchema.safeParse({
    enabled: true,
    tickerText: "",
    autoSlideSec: 4,
    banners: Array.from({ length: 11 }, (_, i) => ({
      id: `b${i}`,
      imageUrl: `https://cdn.example.com/${i}.jpg`,
      active: true,
    })),
  });
  assert.equal(tooMany.success, false);

  const badInterval = customerPromoConfigSchema.safeParse({
    enabled: true,
    autoSlideSec: 1,
    banners: [],
  });
  assert.equal(badInterval.success, false);

  const xssTarget = customerPromoConfigSchema.safeParse({
    enabled: true,
    banners: [
      {
        id: "b1",
        imageUrl: "https://cdn.example.com/1.jpg",
        targetUrl: "javascript:alert(1)",
      },
    ],
  });
  assert.equal(xssTarget.success, false);
});

test("normalizePromoConfig strips corrupt entries and clamps autoSlideSec", () => {
  assert.deepEqual(normalizePromoConfig(null), DEFAULT_CUSTOMER_PROMO_CONFIG);

  const normalized = normalizePromoConfig({
    enabled: 1,
    tickerText: "  Special Diwali Offer  ",
    autoSlideSec: 99,
    bannerPosition: "bottom",
    banners: [
      {
        id: "valid1",
        title: "Offer 1",
        imageUrl: "https://cdn.example.com/1.jpg",
        active: true,
      },
      {
        id: "bad_xss",
        imageUrl: "javascript:alert(1)",
        active: true,
      },
    ],
  });

  assert.equal(normalized.enabled, true);
  assert.equal(normalized.tickerText, "Special Diwali Offer");
  assert.equal(normalized.autoSlideSec, 15);
  assert.equal(normalized.bannerPosition, "bottom");
  assert.equal(normalized.banners.length, 1);
  assert.equal(normalized.banners[0].id, "valid1");

  const fallbackPos = normalizePromoConfig({ enabled: true, bannerPosition: "invalid" });
  assert.equal(fallbackPos.bannerPosition, "top");
});

test("getPublicPromoPayload hides inactive banners and clears payload when disabled", () => {
  const sample = {
    enabled: true,
    tickerText: "Notice text",
    autoSlideSec: 6,
    bannerPosition: "top" as const,
    banners: [
      {
        id: "b1",
        title: "Active",
        imageUrl: "https://cdn.example.com/1.jpg",
        targetUrl: "",
        active: true,
      },
      {
        id: "b2",
        title: "Hidden",
        imageUrl: "https://cdn.example.com/2.jpg",
        targetUrl: "",
        active: false,
      },
    ],
  };

  const live = getPublicPromoPayload(sample);
  assert.equal(live.enabled, true);
  assert.equal(live.tickerText, "Notice text");
  assert.equal(live.banners.length, 1);
  assert.equal(live.banners[0].id, "b1");

  const disabled = getPublicPromoPayload({ ...sample, enabled: false });
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.tickerText, "");
  assert.deepEqual(disabled.banners, []);
});
