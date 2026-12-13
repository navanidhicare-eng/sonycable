"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  buildSaasPlansConfig,
  SaasPlanConfig,
  SaasPlansConfig,
} from "@/lib/saas-plans";
import {
  AlertCircle,
  CheckCircle2,
  Crown,
  Loader2,
  Lock,
  ShieldCheck,
  Tv,
} from "lucide-react";

declare global {
  interface Window {
    Cashfree: any;
    Razorpay: any;
  }
}

interface TenantInfo {
  id: string;
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  status: string;
  validUntil: Date | null;
}

function loadScript(src: string, checkGlobal: () => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window !== "undefined" && checkGlobal()) {
      resolve(true);
      return;
    }
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(true));
      existing.addEventListener("error", () => resolve(false));
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function SubscribeContent() {
  const searchParams = useSearchParams();
  const tenantId = searchParams.get("tenantId")?.trim() || "";
  const initialPlan = searchParams.get("plan") === "yearly" ? "yearly" : "monthly";
  const returnOrderId = searchParams.get("order_id")?.trim() || "";

  const [loading, setLoading] = useState(true);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [plansConfig, setPlansConfig] = useState<SaasPlansConfig>(() => buildSaasPlansConfig());
  const [selectedPlan, setSelectedPlan] = useState<SaasPlanConfig["id"]>(initialPlan);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    paymentId: string;
    amountPaid: number;
    validUntil: string;
  } | null>(null);

  const verifyOrder = useCallback(
    async (
      orderId: string,
      tId: string,
      planId: SaasPlanConfig["id"],
      provider: "cashfree" | "razorpay" = "cashfree",
      paymentId?: string,
      signature?: string
    ) => {
      setIsProcessing(true);
      setError(null);
      try {
        const res = await fetch("/api/saas/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider,
            orderId,
            paymentId,
            signature,
            tenantId: tId,
            planId,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          setError(data?.error || "Verification pending. Please refresh in a moment.");
        } else {
          setSuccessInfo({
            paymentId: data.paymentId,
            amountPaid: data.amountPaid,
            validUntil: data.validUntil,
          });
        }
      } catch (e: any) {
        setError(e?.message || "Unable to verify payment right now.");
      } finally {
        setIsProcessing(false);
      }
    },
    []
  );

  useEffect(() => {
    async function load() {
      if (!tenantId) {
        setError("Invalid subscription link. Please open from the CableKhata app.");
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(
          `/api/saas/tenant-info?tenantId=${encodeURIComponent(tenantId)}`
        );
        const contentType = res.headers.get("content-type") || "";
        const info = contentType.includes("application/json")
          ? await res.json()
          : null;
        if (!res.ok || !info?.tenant) {
          setError(
            info?.error ||
              (res.ok
                ? "Operator account not found."
                : "Unable to load subscription details right now. Please try again.")
          );
          setLoading(false);
          return;
        }
        if (info.plans) {
          setPlansConfig(info.plans);
        }
        const t = info.tenant;
        const validUntil = t.validUntil ? new Date(t.validUntil) : null;

        setTenant({
          id: String(t.id),
          businessName: String(t.businessName || "CableKhata Operator"),
          ownerName: String(t.ownerName || "Operator"),
          ownerEmail: String(t.ownerEmail || ""),
          status: String(t.status || "trial"),
          validUntil: validUntil && !isNaN(validUntil.getTime()) ? validUntil : null,
        });

        if (returnOrderId) {
          await verifyOrder(returnOrderId, String(t.id), initialPlan);
        }
      } catch (e: any) {
        setError(e?.message || "Failed to load subscription account.");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [tenantId, initialPlan, returnOrderId, verifyOrder]);

  const plan = plansConfig[selectedPlan];

  async function handleSubscribePay() {
    if (!tenant) return;
    setError(null);
    setIsProcessing(true);

    try {
      const orderRes = await fetch("/api/saas/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId: tenant.id, planId: plan.id }),
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok || !orderData?.orderId) {
        throw new Error(orderData?.error || "Could not create subscription order.");
      }

      if (orderData.provider === "cashfree") {
        const loaded = await loadScript(
          "https://sdk.cashfree.com/js/v3/cashfree.js",
          () => Boolean(window.Cashfree)
        );
        if (!loaded) throw new Error("Cashfree SDK failed to load.");

        const cashfree = window.Cashfree({
          mode: orderData.environment === "production" ? "production" : "sandbox",
        });

        const result = await cashfree.checkout({
          paymentSessionId: orderData.paymentSessionId,
          redirectTarget: "_modal",
        });

        if (result?.error) {
          setError(result.error.message || "Payment cancelled.");
          setIsProcessing(false);
          return;
        }

        if (result?.paymentDetails) {
          await verifyOrder(orderData.orderId, tenant.id, plan.id, "cashfree");
        } else {
          setIsProcessing(false);
        }
        return;
      }

      const loaded = await loadScript(
        "https://checkout.razorpay.com/v1/checkout.js",
        () => Boolean(window.Razorpay)
      );
      if (!loaded) throw new Error("Razorpay SDK failed to load.");

      const rzp = new window.Razorpay({
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency || "INR",
        name: "CableKhata SaaS",
        description: `${plan.label} (${tenant.businessName})`,
        order_id: orderData.orderId,
        theme: { color: "#0F2A44" },
        handler: async (resp: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          await verifyOrder(
            resp.razorpay_order_id,
            tenant.id,
            plan.id,
            "razorpay",
            resp.razorpay_payment_id,
            resp.razorpay_signature
          );
        },
        modal: { ondismiss: () => setIsProcessing(false) },
      });
      rzp.open();
    } catch (e: any) {
      setError(e?.message || "Payment failed.");
      setIsProcessing(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <Loader2 className="w-7 h-7 animate-spin text-[#00BFA5]" />
      </div>
    );
  }

  if (error && !tenant) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-red-100 p-7 text-center space-y-3 shadow-sm">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
          <h2 className="font-bold text-lg text-slate-900">Subscription Link Error</h2>
          <p className="text-sm text-slate-600">{error}</p>
        </div>
      </div>
    );
  }

  if (successInfo && tenant) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-start justify-center pt-10 px-4 pb-10">
        <div className="max-w-md w-full bg-white rounded-2xl border border-emerald-200 shadow-lg overflow-hidden">
          <div className="bg-gradient-to-r from-[#0F2A44] to-teal-600 p-6 text-center text-white space-y-2">
            <CheckCircle2 className="w-12 h-12 text-[#00BFA5] mx-auto" />
            <h2 className="text-xl font-extrabold">Subscription Activated!</h2>
            <p className="text-xs text-teal-100">
              {tenant.businessName} is now active
            </p>
          </div>
          <div className="p-6 space-y-4 text-sm">
            <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Amount Paid</span>
                <span className="font-bold text-emerald-600">₹{successInfo.amountPaid}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Valid Until</span>
                <span className="font-bold text-slate-900">
                  {new Date(successInfo.validUntil).toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              </div>
              <div className="flex justify-between text-xs pt-2 border-t border-slate-200">
                <span className="text-slate-400">Payment ID</span>
                <span className="font-mono text-slate-600">{successInfo.paymentId}</span>
              </div>
            </div>
            <p className="text-xs text-center text-slate-600 font-medium">
              Return to the <strong>CableKhata</strong> mobile app and tap{" "}
              <strong>Refresh Status</strong> to open your dashboard.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pt-6 sm:pt-10 pb-12 px-4 antialiased">
      <div className="max-w-[460px] mx-auto space-y-4">
        <header className="bg-white rounded-2xl px-4 py-3 border border-slate-200 shadow-xs flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#0F2A44] to-[#00BFA5] text-white flex items-center justify-center">
              <Tv className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-extrabold text-sm text-[#0F2A44]">
                Cable<span className="text-[#00BFA5]">Khata</span> Subscription
              </h1>
              <p className="text-[11px] text-slate-500">Instant Operator Plan Renewal</p>
            </div>
          </div>
          <Crown className="w-5 h-5 text-[#00BFA5]" />
        </header>

        {tenant && (
          <main className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden">
            <div className="bg-[#0F2A44] text-white px-5 py-4">
              <p className="text-[11px] uppercase tracking-wider text-teal-300 font-semibold">
                Operator Account
              </p>
              <h2 className="text-lg font-bold mt-0.5">{tenant.businessName}</h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {tenant.ownerName}
                {tenant.ownerEmail ? ` • ${tenant.ownerEmail}` : ""}
              </p>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Choose Your Plan
              </p>

              <div className="grid grid-cols-1 gap-3">
                {([plansConfig.monthly, plansConfig.yearly] as SaasPlanConfig[]).map((p) => {
                  const active = selectedPlan === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlan(p.id)}
                      className={`text-left p-4 rounded-xl border-2 transition cursor-pointer ${
                        active
                          ? "border-[#00BFA5] bg-teal-50/40"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#0F2A44]">{p.label}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-100 text-teal-800">
                            {p.badge}
                          </span>
                        </div>
                        <span className="text-lg font-black text-[#0F2A44]">
                          ₹{p.priceInRupees}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">{p.description}</p>
                    </button>
                  );
                })}
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="button"
                disabled={isProcessing}
                onClick={handleSubscribePay}
                className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-[#0F2A44] to-teal-600 hover:opacity-95 disabled:opacity-60 text-white font-bold py-3.5 px-5 rounded-xl shadow-md transition cursor-pointer"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Processing payment...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>
                      Pay ₹{plan.priceInRupees} &amp; Activate ({plan.durationDays} Days)
                    </span>
                  </>
                )}
              </button>

              <p className="text-center text-[11px] text-slate-500 flex items-center justify-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>UPI • PhonePe • GPay • Paytm • Cards (Instant Activation)</span>
              </p>
            </div>
          </main>
        )}
      </div>
    </div>
  );
}

export default function SubscribePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-[#00BFA5]" />
        </div>
      }
    >
      <SubscribeContent />
    </Suspense>
  );
}
