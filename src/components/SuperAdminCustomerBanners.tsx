"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Megaphone,
  Save,
  Trash2,
} from "lucide-react";
import {
  CustomerPromoConfig,
  DEFAULT_CUSTOMER_PROMO_CONFIG,
  PromoBannerItem,
  isValidPromoImageUrl,
  isValidPromoTargetUrl,
} from "@/lib/promo-banners";

export default function SuperAdminCustomerBanners() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<CustomerPromoConfig>({
    ...DEFAULT_CUSTOMER_PROMO_CONFIG,
  });

  // Draft inputs for adding a new banner via Image URL paste
  const [newImageUrl, setNewImageUrl] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newTargetUrl, setNewTargetUrl] = useState("");
  const [brokenPreviewIds, setBrokenPreviewIds] = useState<Record<string, boolean>>({});
  const [dirty, setDirty] = useState(false);

  const loadConfig = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/customer-banners", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load banner settings");
      if (data?.config) {
        setConfig({
          enabled: Boolean(data.config.enabled),
          tickerText: String(data.config.tickerText || ""),
          autoSlideSec: Number(data.config.autoSlideSec || 4),
          bannerPosition: data.config.bannerPosition === "bottom" ? "bottom" : "top",
          banners: Array.isArray(data.config.banners) ? data.config.banners : [],
        });
      }
      setDirty(false);
      setBrokenPreviewIds({});
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Failed to load customer banners",
        description: err?.message || "Could not load customer promo configuration.",
      });
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleAddBanner = () => {
    const imageUrl = newImageUrl.trim();
    const title = newTitle.trim();
    const targetUrl = newTargetUrl.trim();

    if (config.banners.length >= 10) {
      toast({
        variant: "destructive",
        title: "Banner limit reached",
        description: "Maximum 10 banners allowed.",
      });
      return;
    }

    if (!isValidPromoImageUrl(imageUrl)) {
      toast({
        variant: "destructive",
        title: "Invalid Image URL",
        description: "Paste a valid HTTPS image URL (e.g. https://.../banner.jpg).",
      });
      return;
    }

    if (!isValidPromoTargetUrl(targetUrl)) {
      toast({
        variant: "destructive",
        title: "Invalid Click Link",
        description: "Optional click link must start with https://, http://, or tel:...",
      });
      return;
    }

    const id = `bn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const nextItem: PromoBannerItem = {
      id,
      imageUrl,
      title: title.slice(0, 80),
      targetUrl,
      active: true,
    };

    setConfig((prev) => ({
      ...prev,
      banners: [...prev.banners, nextItem],
    }));
    setNewImageUrl("");
    setNewTitle("");
    setNewTargetUrl("");
    setDirty(true);
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= config.banners.length) return;
    setConfig((prev) => {
      const next = [...prev.banners];
      const [item] = next.splice(index, 1);
      next.splice(targetIndex, 0, item);
      return { ...prev, banners: next };
    });
    setDirty(true);
  };

  const handleToggleBanner = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      banners: prev.banners.map((b) => (b.id === id ? { ...b, active: !b.active } : b)),
    }));
    setDirty(true);
  };

  const handleRemoveBanner = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      banners: prev.banners.filter((b) => b.id !== id),
    }));
    setDirty(true);
  };

  const handleSave = async () => {
    if (!user) return;
    let bannersToSave = [...config.banners];

    const draftImageUrl = newImageUrl.trim();
    const draftTitle = newTitle.trim();
    const draftTargetUrl = newTargetUrl.trim();
    if (draftImageUrl) {
      if (bannersToSave.length >= 10) {
        toast({
          variant: "destructive",
          title: "Banner limit reached",
          description: "Maximum 10 banners allowed.",
        });
        return;
      }
      if (!isValidPromoImageUrl(draftImageUrl)) {
        toast({
          variant: "destructive",
          title: "Invalid Image URL",
          description: "Paste a valid HTTPS image URL (e.g. https://.../banner.jpg).",
        });
        return;
      }
      if (!isValidPromoTargetUrl(draftTargetUrl)) {
        toast({
          variant: "destructive",
          title: "Invalid Click Link",
          description: "Optional click link must start with https://, http://, or tel:...",
        });
        return;
      }
      bannersToSave = [
        ...bannersToSave,
        {
          id: `bn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          imageUrl: draftImageUrl,
          title: draftTitle.slice(0, 80),
          targetUrl: draftTargetUrl,
          active: true,
        },
      ];
    }

    for (const b of bannersToSave) {
      if (!isValidPromoImageUrl(b.imageUrl)) {
        toast({
          variant: "destructive",
          title: "Invalid Image URL in list",
          description: `Please check URL for "${b.title || b.id}".`,
        });
        return;
      }
      if (!isValidPromoTargetUrl(b.targetUrl || "")) {
        toast({
          variant: "destructive",
          title: "Invalid Click Link in list",
          description: `Please check target link for "${b.title || b.id}".`,
        });
        return;
      }
    }

    setSaving(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/customer-banners", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          enabled: config.enabled,
          tickerText: config.tickerText.trim().slice(0, 240),
          autoSlideSec: Math.min(15, Math.max(3, Number(config.autoSlideSec || 4))),
          bannerPosition: config.bannerPosition === "bottom" ? "bottom" : "top",
          banners: bannersToSave,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to save promo banners");
      if (data?.config) {
        setConfig(data.config);
      }
      if (draftImageUrl) {
        setNewImageUrl("");
        setNewTitle("");
        setNewTargetUrl("");
      }
      setDirty(false);
      toast({
        title: "Customer Promo Banners Saved",
        description: config.enabled
          ? "Live now for logged-in customers on Pay & Passbook pages."
          : "Saved as disabled (hidden from customers).",
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Save failed",
        description: err?.message || "Could not save banner configuration.",
      });
    } finally {
      setSaving(false);
    }
  };

  const activeCount = config.banners.filter((b) => b.active).length;

  return (
    <Card className="border-indigo-200/80 shadow-sm bg-gradient-to-br from-white to-indigo-50/30">
      <CardHeader className="pb-3 flex flex-row flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Megaphone className="h-5 w-5 text-indigo-600" />
            <CardTitle className="text-base font-bold">
              Customer Portal Ads &amp; Scrolling Banners
            </CardTitle>
            <Badge
              variant={config.enabled ? "default" : "secondary"}
              className={
                config.enabled
                  ? "bg-emerald-600 hover:bg-emerald-600 text-white"
                  : ""
              }
            >
              {config.enabled ? `LIVE (${activeCount} active)` : "DISABLED"}
            </Badge>
            {dirty && (
              <Badge variant="outline" className="border-amber-400 text-amber-700 bg-amber-50">
                Unsaved Changes
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Shown <strong>only after customer login</strong> (Pay &amp; Passbook pages). Top scrolling ticker + Top/Bottom image carousel. Zero Operator APK update needed.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant={config.enabled ? "outline" : "default"}
            size="sm"
            disabled={loading || saving}
            onClick={() => {
              setConfig((prev) => ({ ...prev, enabled: !prev.enabled }));
              setDirty(true);
            }}
          >
            {config.enabled ? "Turn OFF" : "Turn ON"}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={loading || saving}
            onClick={handleSave}
            className="gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Save Banners
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground py-3">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading customer banner settings...
          </div>
        ) : (
          <>
            {/* Top Ticker, Position Switch & Slide Speed */}
            <div className="grid grid-cols-1 md:grid-cols-6 gap-3 bg-white border rounded-xl p-3">
              <div className="md:col-span-3 space-y-1">
                <label className="text-xs font-semibold text-slate-700">
                  Top Scrolling Ticker Text (Optional, 1-line announcement)
                </label>
                <Input
                  placeholder="e.g. Pay your monthly cable bill before the 5th for uninterrupted HD channels!"
                  maxLength={240}
                  value={config.tickerText}
                  onChange={(e) => {
                    setConfig((prev) => ({ ...prev, tickerText: e.target.value }));
                    setDirty(true);
                  }}
                />
              </div>
              <div className="md:col-span-2 space-y-1">
                <label className="text-xs font-semibold text-slate-700">
                  Banner Position (పైనా / కింద)
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setConfig((prev) => ({ ...prev, bannerPosition: "top" }));
                      setDirty(true);
                    }}
                    className={`py-1.5 px-2 rounded-md text-xs font-semibold transition ${
                      config.bannerPosition === "top"
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Top (పైన)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfig((prev) => ({ ...prev, bannerPosition: "bottom" }));
                      setDirty(true);
                    }}
                    className={`py-1.5 px-2 rounded-md text-xs font-semibold transition ${
                      config.bannerPosition === "bottom"
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Bottom (కింద)
                  </button>
                </div>
              </div>
              <div className="md:col-span-1 space-y-1">
                <label className="text-xs font-semibold text-slate-700">
                  Auto-Slide (sec)
                </label>
                <Input
                  type="number"
                  min={3}
                  max={15}
                  value={config.autoSlideSec}
                  onChange={(e) => {
                    const num = Math.min(15, Math.max(3, Number(e.target.value) || 4));
                    setConfig((prev) => ({ ...prev, autoSlideSec: num }));
                    setDirty(true);
                  }}
                />
              </div>
            </div>

            {/* Add Banner by Image URL */}
            <div className="bg-white border border-dashed border-indigo-200 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-indigo-900 flex items-center gap-1.5">
                  <ImagePlus className="h-4 w-4 text-indigo-600" />
                  Add Image Banner ({config.banners.length}/10)
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Recommended size: 16:7 landscape (e.g. 1200×525)
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                <div className="md:col-span-5">
                  <Input
                    placeholder="Paste HTTPS Image URL (https://...)"
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                  />
                </div>
                <div className="md:col-span-3">
                  <Input
                    placeholder="Title (optional)"
                    maxLength={80}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                  />
                </div>
                <div className="md:col-span-3">
                  <Input
                    placeholder="Click Link https:// or tel: (optional)"
                    value={newTargetUrl}
                    onChange={(e) => setNewTargetUrl(e.target.value)}
                  />
                </div>
                <div className="md:col-span-1">
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full font-semibold"
                    onClick={handleAddBanner}
                  >
                    Add
                  </Button>
                </div>
              </div>
            </div>

            {/* Current Banners List */}
            {config.banners.length === 0 ? (
              <p className="text-xs text-muted-foreground italic text-center py-2">
                No image banners added yet. Paste an HTTPS image URL above and click Add.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {config.banners.map((banner, idx) => {
                  const isBroken = Boolean(brokenPreviewIds[banner.id]);
                  return (
                    <div
                      key={banner.id}
                      className={`flex gap-3 p-2.5 rounded-xl border bg-white ${
                        banner.active ? "border-slate-200" : "border-slate-200 opacity-60"
                      }`}
                    >
                      <div className="w-28 h-16 rounded-lg overflow-hidden bg-slate-100 border shrink-0 flex items-center justify-center">
                        {isBroken ? (
                          <span className="text-[10px] text-rose-600 px-1 text-center font-medium">
                            Image failed to load
                          </span>
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={banner.imageUrl}
                            alt={banner.title || `Banner ${idx + 1}`}
                            className="w-full h-full object-cover"
                            onError={() =>
                              setBrokenPreviewIds((prev) => ({
                                ...prev,
                                [banner.id]: true,
                              }))
                            }
                          />
                        )}
                      </div>

                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              #{idx + 1} {banner.title || "Untitled Banner"}
                            </p>
                            <Badge
                              variant={banner.active ? "outline" : "secondary"}
                              className="text-[10px] px-1.5 py-0"
                            >
                              {banner.active ? "Active" : "Hidden"}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {banner.imageUrl}
                          </p>
                          {banner.targetUrl && (
                            <p className="text-[11px] text-indigo-600 truncate flex items-center gap-1 mt-0.5">
                              <ExternalLink className="h-3 w-3 shrink-0" />
                              {banner.targetUrl}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1 mt-1.5">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            disabled={idx === 0}
                            onClick={() => handleMove(idx, -1)}
                            title="Move Up"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            disabled={idx === config.banners.length - 1}
                            onClick={() => handleMove(idx, 1)}
                            title="Move Down"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[11px]"
                            onClick={() => handleToggleBanner(banner.id)}
                          >
                            {banner.active ? (
                              <>
                                <EyeOff className="h-3 w-3 mr-1" /> Hide
                              </>
                            ) : (
                              <>
                                <Eye className="h-3 w-3 mr-1" /> Show
                              </>
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-rose-600 hover:text-rose-700 ml-auto"
                            onClick={() => handleRemoveBanner(banner.id)}
                            title="Remove Banner"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
