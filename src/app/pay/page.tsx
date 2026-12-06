"use client";

import React, { Suspense, useEffect, useState, useMemo, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { db } from "@/lib/firebase";
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import {
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  Lock,
  Loader2,
  ArrowRight,
  Phone,
  Tv,
  BookOpen,
} from "lucide-react";
import { PolicyFooter } from "@/components/policy-footer";

const DEFAULT_BUSINESS_NAME = "CableKhata Billing";
const DEFAULT_HELPLINE = "9010737882";
const MIN_AMOUNT = 1;
const MAX_AMOUNT = 50000;

interface CustomerRecord {
  id: string;
  name: string;
  customerId: string;
  mobile: string;
  balanceAmount: number;
  adminId?: string;
}

interface PaymentSuccessState {
  paymentId: string;
  amountPaid: number;
  newBalance: number;
}

declare global {
  interface Window {
    Razorpay: any;
    Cashfree: any;
  }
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

function PayContent() {
  const searchParams = useSearchParams();
  const customerParam = searchParams.get("id")?.trim() || "";
  const initialAmtParam = searchParams.get("amt")?.trim() || "";
  const returnOrderIdParam = searchParams.get("order_id")?.trim() || "";

  const [loading, setLoading] = useState<boolean>(true);
  const [customer, setCustomer] = useState<CustomerRecord | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [amountStr, setAmountStr] = useState<string>("");
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [paymentSuccess, setPaymentSuccess] = useState<PaymentSuccessState | null>(null);
  const [businessName, setBusinessName] = useState<string>(DEFAULT_BUSINESS_NAME);
  const [helpline, setHelpline] = useState<string>(DEFAULT_HELPLINE);

  const initAmount = (cust: CustomerRecord, initialAmt: string) => {
    const parsedInitial = parseFloat(initialAmt);
    if (!isNaN(parsedInitial) && parsedInitial >= MIN_AMOUNT && parsedInitial <= MAX_AMOUNT) {
      setAmountStr(parsedInitial.toFixed(0));
    } else if (cust.balanceAmount > 0) {
      setAmountStr(cust.balanceAmount.toFixed(0));
    } else {
      setAmountStr("300");
    }
  };

  const verifyCashfreeOrder = useCallback(async (orderId: string, customerDocId: string) => {
    setIsProcessing(true);
    setPayError(null);
    try {
      const verifyRes = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "cashfree",
          orderId,
          customerDocId,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData?.success) {
        setPayError(
          verifyData?.error || "Payment verification is pending. Please check your passbook."
        );
      } else {
        setCustomer((prev) =>
          prev ? { ...prev, balanceAmount: verifyData.newBalance } : prev
        );
        setPaymentSuccess({
          paymentId: verifyData.paymentId,
          amountPaid: verifyData.amountPaid,
          newBalance: verifyData.newBalance,
        });
      }
    } catch (e: any) {
      setPayError(e?.message || "Unable to verify payment right now. Please check your passbook.");
    } finally {
      setIsProcessing(false);
    }
  }, []);

  useEffect(() => {
    async function loadCustomer() {
      if (!customerParam) {
        setFetchError("This payment link is invalid or incomplete.");
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setFetchError(null);

        let loadedCust: CustomerRecord | null = null;

        const docSnap = await getDoc(doc(db, "customers", customerParam));
        if (docSnap.exists()) {
          const data = docSnap.data();
          loadedCust = {
            id: docSnap.id,
            name: data.name || "Subscriber",
            customerId: data.customerId || customerParam,
            mobile: data.mobile || "",
            balanceAmount: Number(data.balanceAmount ?? 0),
            adminId: (data.adminId || data.userId || "").toString(),
          };
        } else {
          const qByCustId = query(
            collection(db, "customers"),
            where("customerId", "==", customerParam)
          );
          const snapByCustId = await getDocs(qByCustId);
          if (!snapByCustId.empty) {
            const foundDoc = snapByCustId.docs[0];
            const data = foundDoc.data();
            loadedCust = {
              id: foundDoc.id,
              name: data.name || "Subscriber",
              customerId: data.customerId || customerParam,
              mobile: data.mobile || "",
              balanceAmount: Number(data.balanceAmount ?? 0),
              adminId: (data.adminId || data.userId || "").toString(),
            };
          }
        }

        if (!loadedCust) {
          setFetchError("Subscriber account not found. Please contact our helpline.");
          return;
        }

        if (loadedCust.adminId) {
          try {
            const tenantSnap = await getDoc(doc(db, "tenants", loadedCust.adminId));
            if (tenantSnap.exists()) {
              const tData = tenantSnap.data();
              if (tData.businessName) setBusinessName(String(tData.businessName));
              if (tData.helpline) setHelpline(String(tData.helpline));
            }
          } catch {
            // Fall back cleanly to default branding
          }
        }

        setCustomer(loadedCust);
        initAmount(loadedCust, initialAmtParam);

        if (returnOrderIdParam) {
          await verifyCashfreeOrder(returnOrderIdParam, loadedCust.id);
        }
      } catch (err) {
        console.error("Error fetching customer:", err);
        setFetchError("Unable to reach billing servers. Please try again in a moment.");
      } finally {
        setLoading(false);
      }
    }

    loadCustomer();
  }, [customerParam, initialAmtParam, returnOrderIdParam, verifyCashfreeOrder]);

  const validAmount = useMemo(() => {
    const num = parseFloat(amountStr);
    if (isNaN(num) || num < MIN_AMOUNT) return null;
    if (num > MAX_AMOUNT) return MAX_AMOUNT;
    return Math.round(num * 100) / 100;
  }, [amountStr]);

  const remainingDue = useMemo(() => {
    if (!customer || validAmount === null) return null;
    return Math.round((customer.balanceAmount - validAmount) * 100) / 100;
  }, [customer, validAmount]);

  const handlePayNow = async () => {
    if (!customer || !validAmount) return;
    setPayError(null);
    setIsProcessing(true);

    try {
      const orderRes = await fetch("/api/payments/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerDocId: customer.id,
          amount: validAmount,
        }),
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok || !orderData?.orderId) {
        throw new Error(orderData?.error || "Unable to initialize payment session.");
      }

      if (orderData.provider === "cashfree") {
        const loaded = await loadScript(
          "https://sdk.cashfree.com/js/v3/cashfree.js",
          () => Boolean(window.Cashfree)
        );
        if (!loaded) {
          throw new Error("Payment gateway failed to load. Please check your connection.");
        }

        const cashfree = window.Cashfree({
          mode: orderData.environment === "production" ? "production" : "sandbox",
        });

        const result = await cashfree.checkout({
          paymentSessionId: orderData.paymentSessionId,
          redirectTarget: "_modal",
        });

        if (result?.error) {
          setPayError(result.error.message || "Payment was cancelled.");
          setIsProcessing(false);
          return;
        }

        if (result?.paymentDetails) {
          await verifyCashfreeOrder(orderData.orderId, customer.id);
        } else {
          setIsProcessing(false);
        }
        return;
      }

      const loaded = await loadScript(
        "https://checkout.razorpay.com/v1/checkout.js",
        () => Boolean(window.Razorpay)
      );
      if (!loaded) {
        throw new Error("Payment gateway failed to load. Please check your connection.");
      }

      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency || "INR",
        name: businessName,
        description: `Account #${customer.customerId}`,
        order_id: orderData.orderId,
        prefill: {
          name: customer.name,
          contact: customer.mobile.replace(/[^0-9]/g, "").slice(-10),
        },
        theme: { color: "#F97316" },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyRes = await fetch("/api/payments/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                provider: "razorpay",
                orderId: response.razorpay_order_id,
                paymentId: response.razorpay_payment_id,
                signature: response.razorpay_signature,
                customerDocId: customer.id,
              }),
            });
            const verifyData = await verifyRes.json();
            if (!verifyRes.ok || !verifyData?.success) {
              setPayError(verifyData?.error || "Payment captured; balance will sync shortly.");
            } else {
              setCustomer((prev) =>
                prev ? { ...prev, balanceAmount: verifyData.newBalance } : prev
              );
              setPaymentSuccess({
                paymentId: response.razorpay_payment_id,
                amountPaid: verifyData.amountPaid ?? validAmount,
                newBalance: verifyData.newBalance,
              });
            }
          } catch (e: any) {
            setPayError(e?.message || "Verification error. Please check your passbook.");
          } finally {
            setIsProcessing(false);
          }
        },
        modal: { ondismiss: () => setIsProcessing(false) },
      };

      const rzp = new window.Razorpay(options);
      rzp.on("payment.failed", (resp: any) => {
        setPayError(resp?.error?.description || "Payment failed. Please try again.");
        setIsProcessing(false);
      });
      rzp.open();
    } catch (err: any) {
      setPayError(err?.message || "Something went wrong. Please try again.");
      setIsProcessing(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-orange-50/60 via-white to-slate-50 flex items-start justify-center pt-20 px-4">
        <div className="bg-white px-6 py-4 rounded-2xl shadow-sm border border-orange-100 flex items-center gap-3 text-slate-700 text-sm font-medium">
          <Loader2 className="w-5 h-5 text-orange-500 animate-spin" />
          <span>Loading your bill details...</span>
        </div>
      </div>
    );
  }

  if (fetchError || !customer) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-orange-50/60 via-white to-slate-50 px-4 pt-10 pb-8">
        <div className="max-w-md w-full mx-auto space-y-6">
          <div className="bg-white rounded-2xl shadow-lg border border-red-100 p-7 text-center space-y-5">
            <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-slate-900">Unable to Open Payment Link</h2>
              <p className="text-slate-600 text-sm leading-relaxed">{fetchError}</p>
            </div>
            <a
              href={`tel:+91${helpline}`}
              className="w-full inline-flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold py-3.5 px-4 rounded-xl shadow-sm transition"
            >
              <Phone className="w-4 h-4" />
              Call Support (+91 {helpline})
            </a>
          </div>
          <PolicyFooter />
        </div>
      </div>
    );
  }

  if (paymentSuccess) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-orange-50/50 via-white to-slate-50 px-4 pt-6 sm:pt-10 pb-10">
        <div className="max-w-md w-full mx-auto space-y-5">
          <div className="bg-white rounded-2xl shadow-[0_12px_35px_rgba(15,23,42,0.08)] border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-6 text-center text-white space-y-2">
              <div className="w-12 h-12 bg-white/20 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7 text-white" />
              </div>
              <h2 className="text-xl font-bold tracking-tight">Payment Successful!</h2>
              <p className="text-xs text-emerald-50 font-medium">
                చెల్లింపు పూర్తయింది • Balance updated instantly
              </p>
            </div>

            <div className="p-6 space-y-5">
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-3 text-sm">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-slate-500">Customer</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {customer.name} (#{customer.customerId})
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Amount Paid</span>
                  <span className="text-base font-bold text-emerald-600 tabular-nums">
                    ₹{paymentSuccess.amountPaid.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Updated Balance</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {paymentSuccess.newBalance < 0
                      ? `-₹${Math.abs(paymentSuccess.newBalance).toLocaleString("en-IN")} (Advance)`
                      : `₹${paymentSuccess.newBalance.toLocaleString("en-IN")}`}
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs pt-2.5 border-t border-slate-200">
                  <span className="text-slate-400">Reference ID</span>
                  <span className="font-mono text-slate-600 truncate max-w-[190px]">
                    {paymentSuccess.paymentId}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <a
                  href={`/passbook?id=${customer.id}`}
                  className="w-full inline-flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold py-3.5 px-4 rounded-xl shadow-sm transition"
                >
                  <BookOpen className="w-4 h-4" />
                  View Passbook (పాస్‌బుక్)
                  <ArrowUpRight className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => setPaymentSuccess(null)}
                  className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 transition cursor-pointer"
                >
                  Make another payment
                </button>
              </div>
            </div>
          </div>
          <PolicyFooter />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-orange-50/70 via-slate-50 to-white px-3 sm:px-6 pt-4 sm:pt-8 pb-10 antialiased">
      <div className="max-w-[460px] w-full mx-auto space-y-4">
        {/* Top Brand Header matching Sony Cable Orange + Navy Theme */}
        <header className="bg-white rounded-2xl px-4 py-3 shadow-sm border border-orange-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500 to-orange-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Tv className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="font-bold text-slate-900 text-sm sm:text-base tracking-tight truncate">
                  {businessName}
                </h1>
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                Official Online Bill Payment Portal
              </p>
            </div>
          </div>

          <a
            href={`tel:+91${helpline}`}
            className="inline-flex items-center gap-1.5 bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 text-xs font-semibold px-3 py-1.5 rounded-full transition shrink-0"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Help</span>
          </a>
        </header>

        {/* Main Checkout Card (Top-aligned, Responsive) */}
        <main className="bg-white rounded-2xl shadow-[0_10px_35px_rgba(15,23,42,0.08)] border border-slate-200/90 overflow-hidden">
          {/* Dark Navy Customer Summary Banner (matches Sony Cable theme) */}
          <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-orange-300">
                Customer Details
              </p>
              <h2 className="text-base sm:text-lg font-bold text-white truncate mt-0.5">
                {customer.name}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5 font-mono truncate">
                ID: {customer.customerId}
                {customer.mobile ? ` • ${customer.mobile}` : ""}
              </p>
            </div>

            <div className="text-right shrink-0 bg-white/10 px-3.5 py-2 rounded-xl border border-white/15">
              <p className="text-[10px] sm:text-[11px] font-medium text-slate-300">
                Pending Due (బాకీ)
              </p>
              <p
                className={`text-lg sm:text-xl font-extrabold tabular-nums mt-0.5 ${
                  customer.balanceAmount > 0 ? "text-orange-400" : "text-emerald-400"
                }`}
              >
                ₹{customer.balanceAmount.toLocaleString("en-IN")}
              </p>
            </div>
          </div>

          {/* Payment Input & CTA */}
          <div className="p-5 sm:p-6 space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="amount-input"
                  className="text-xs sm:text-sm font-semibold text-slate-700"
                >
                  Pay Amount (చెల్లించాల్సిన మొత్తం)
                </label>
                {customer.balanceAmount > 0 && validAmount !== customer.balanceAmount && (
                  <button
                    type="button"
                    onClick={() => setAmountStr(customer.balanceAmount.toFixed(0))}
                    className="text-xs font-semibold text-orange-600 hover:text-orange-700 underline underline-offset-2 transition cursor-pointer"
                  >
                    Pay Full ₹{customer.balanceAmount.toLocaleString("en-IN")}
                  </button>
                )}
              </div>

              <div className="relative group">
                <span className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-2xl font-bold text-orange-500 group-focus-within:text-orange-600 transition-colors">
                  ₹
                </span>
                <input
                  id="amount-input"
                  type="number"
                  inputMode="decimal"
                  min={MIN_AMOUNT}
                  max={MAX_AMOUNT}
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9.]/g, ""))}
                  placeholder="0"
                  className="w-full pl-10 pr-4 py-3.5 text-3xl font-bold tracking-tight tabular-nums text-slate-900 bg-orange-50/30 border-2 border-orange-200 rounded-xl focus:outline-none focus:bg-white focus:ring-4 focus:ring-orange-500/15 focus:border-orange-500 transition"
                />
              </div>

              {validAmount !== null && remainingDue !== null && (
                <div
                  className={`flex items-center gap-2 text-xs font-medium px-3 py-2 rounded-lg border ${
                    remainingDue === 0
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : remainingDue < 0
                      ? "bg-sky-50 text-sky-700 border-sky-200"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {remainingDue === 0
                      ? "Full pending due will be cleared"
                      : remainingDue < 0
                      ? `Includes ₹${Math.abs(remainingDue).toLocaleString("en-IN")} advance credit`
                      : `Remaining due after payment: ₹${remainingDue.toLocaleString("en-IN")}`}
                  </span>
                </div>
              )}
            </div>

            {payError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{payError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={!validAmount || isProcessing}
              onClick={handlePayNow}
              className="w-full min-h-[52px] flex items-center justify-center gap-2 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 active:scale-[0.99] disabled:from-slate-300 disabled:to-slate-300 disabled:text-slate-500 text-white font-bold py-3.5 px-5 rounded-xl shadow-md shadow-orange-500/25 transition-all text-sm sm:text-base cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Processing securely...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 opacity-90" />
                  <span className="tabular-nums">
                    Pay ₹{validAmount ? validAmount.toLocaleString("en-IN") : 0} Now (చెల్లించండి)
                  </span>
                  <ArrowRight className="w-4 h-4 opacity-90" />
                </>
              )}
            </button>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2 py-0.5 rounded-md font-semibold bg-[#5F259F]/10 text-[#5F259F]">
                  PhonePe
                </span>
                <span className="px-2 py-0.5 rounded-md font-semibold bg-blue-50 text-blue-700">
                  GPay
                </span>
                <span className="px-2 py-0.5 rounded-md font-semibold bg-sky-50 text-sky-700">
                  Paytm
                </span>
                <span className="px-2 py-0.5 rounded-md font-semibold bg-emerald-50 text-emerald-700">
                  UPI
                </span>
              </div>

              <a
                href={`/passbook?id=${customer.id}`}
                className="text-orange-600 hover:text-orange-700 font-semibold inline-flex items-center gap-1 transition"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>View Passbook (పాస్‌బుక్)</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </main>

        {/* Trust & Policy Footer */}
        <div className="space-y-1.5 text-center pt-1">
          <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 font-medium">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>100% Secure Payment • Instant Balance Update</span>
          </p>
          <PolicyFooter />
        </div>
      </div>
    </div>
  );
}

export default function PayPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gradient-to-b from-orange-50/60 via-white to-slate-50 flex items-start justify-center pt-20 px-4">
          <Loader2 className="w-6 h-6 text-orange-500 animate-spin" />
        </div>
      }
    >
      <PayContent />
    </Suspense>
  );
}
