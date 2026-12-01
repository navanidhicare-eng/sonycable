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
  Sparkles,
  BookOpen,
  Zap,
  BadgeCheck,
} from "lucide-react";
import { PolicyFooter } from "@/components/policy-footer";

const BUSINESS_NAME = "SONY CABLE & DTH SERVICE";
const HELPLINE = "9010737882";
const MIN_AMOUNT = 1;
const MAX_AMOUNT = 50000;

interface CustomerRecord {
  id: string;
  name: string;
  customerId: string;
  mobile: string;
  balanceAmount: number;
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
          verifyData?.error ||
            "చెల్లింపు ధృవీకరణ పెండింగ్‌లో ఉంది. దయచేసి పాస్‌బుక్ చూడండి. (Verification pending)"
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
      setPayError(
        e?.message ||
          "చెల్లింపు వివరాలు తనిఖీ చేయలేకపోయాము. దయచేసి పాస్‌బుక్ చూడండి."
      );
    } finally {
      setIsProcessing(false);
    }
  }, []);

  useEffect(() => {
    async function loadCustomer() {
      if (!customerParam) {
        setFetchError("ఈ పేమెంట్ లింక్ సరైనది కాదు. దయచేసి సరైన లింక్‌ను ఓపెన్ చేయండి.");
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
            };
          }
        }

        if (!loadedCust) {
          setFetchError(
            "మీ ఖాతా వివరాలు దొరకలేదు. దయచేసి కేబుల్ ఆపరేటర్‌కు ఫోన్ చేయండి."
          );
          return;
        }

        setCustomer(loadedCust);
        initAmount(loadedCust, initialAmtParam);

        if (returnOrderIdParam) {
          await verifyCashfreeOrder(returnOrderIdParam, loadedCust.id);
        }
      } catch (err) {
        console.error("Error fetching customer:", err);
        setFetchError("సర్వర్‌తో కనెక్ట్ కాలేదు. దయచేసి కొద్దిసేపటి తర్వాత మళ్ళీ ప్రయత్నించండి.");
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
        throw new Error(orderData?.error || "పేమెంట్ ప్రారంభించలేకపోయాము. మళ్ళీ ప్రయత్నించండి.");
      }

      if (orderData.provider === "cashfree") {
        const loaded = await loadScript(
          "https://sdk.cashfree.com/js/v3/cashfree.js",
          () => Boolean(window.Cashfree)
        );
        if (!loaded) {
          throw new Error("పేమెంట్ గేట్‌వే లోడ్ కాలేదు. ఇంటర్నెట్ చెక్ చేసి మళ్ళీ ప్రయత్నించండి.");
        }

        const cashfree = window.Cashfree({
          mode: orderData.environment === "production" ? "production" : "sandbox",
        });

        const result = await cashfree.checkout({
          paymentSessionId: orderData.paymentSessionId,
          redirectTarget: "_modal",
        });

        if (result?.error) {
          setPayError(result.error.message || "పేమెంట్ రద్దు చేయబడింది (Payment Cancelled).");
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
        throw new Error("పేమెంట్ గేట్‌వే లోడ్ కాలేదు. ఇంటర్నెట్ చెక్ చేసి మళ్ళీ ప్రయత్నించండి.");
      }

      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency || "INR",
        name: BUSINESS_NAME,
        description: `Account #${customer.customerId}`,
        order_id: orderData.orderId,
        prefill: {
          name: customer.name,
          contact: customer.mobile.replace(/[^0-9]/g, "").slice(-10),
        },
        theme: { color: "#4F46E5" },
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
              setPayError(
                verifyData?.error || "పేమెంట్ పూర్తయింది; కొద్దిసేపట్లో బ్యాలెన్స్ అప్‌డేట్ అవుతుంది."
              );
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
            setPayError(e?.message || "ధృవీకరణ లోపం. దయచేసి పాస్‌బుక్ చూడండి.");
          } finally {
            setIsProcessing(false);
          }
        },
        modal: { ondismiss: () => setIsProcessing(false) },
      };

      const rzp = new window.Razorpay(options);
      rzp.on("payment.failed", (resp: any) => {
        setPayError(resp?.error?.description || "పేమెంట్ విఫలమైంది. మళ్ళీ ప్రయత్నించండి.");
        setIsProcessing(false);
      });
      rzp.open();
    } catch (err: any) {
      setPayError(err?.message || "సమస్య వచ్చింది. దయచేసి మళ్ళీ ప్రయత్నించండి.");
      setIsProcessing(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-sky-50 to-emerald-50 flex flex-col items-center justify-center p-6">
        <div className="bg-white/90 backdrop-blur-md px-6 py-5 rounded-2xl shadow-lg border border-indigo-100 flex items-center gap-3.5 text-indigo-950">
          <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
          <div>
            <p className="font-semibold text-sm">మీ బిల్లు వివరాలు లోడ్ అవుతున్నాయి...</p>
            <p className="text-xs text-slate-500">Loading secure billing portal</p>
          </div>
        </div>
      </div>
    );
  }

  if (fetchError || !customer) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-sky-50 to-slate-100 flex flex-col items-center justify-between p-6">
        <div />
        <div className="max-w-md w-full bg-white rounded-3xl shadow-xl border border-red-100 p-8 text-center space-y-5">
          <div className="w-14 h-14 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto border border-red-100">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-900">లింక్ ఓపెన్ కాలేదు</h2>
            <p className="text-slate-600 text-sm leading-relaxed">{fetchError}</p>
          </div>
          <a
            href={`tel:+91${HELPLINE}`}
            className="w-full inline-flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white text-sm font-semibold py-3.5 px-5 rounded-2xl shadow-md transition"
          >
            <Phone className="w-4 h-4" />
            సహాయం కోసం కాల్ చేయండి (+91 {HELPLINE})
          </a>
        </div>
        <PolicyFooter />
      </div>
    );
  }

  if (paymentSuccess) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-teal-50 to-sky-50 flex flex-col items-center justify-between py-8 px-4">
        <div />
        <div className="max-w-md w-full bg-white rounded-3xl shadow-xl border border-emerald-100 overflow-hidden">
          <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 px-6 py-7 text-center text-white space-y-2">
            <div className="w-14 h-14 bg-white/20 backdrop-blur-sm rounded-full flex items-center justify-center mx-auto ring-4 ring-white/20">
              <CheckCircle2 className="w-8 h-8 text-white" />
            </div>
            <h2 className="text-2xl font-bold tracking-tight">చెల్లింపు విజయవంతం!</h2>
            <p className="text-xs text-emerald-50 font-medium">
              Payment Successful • మీ బిల్లు వెంటనే అప్‌డేట్ చేయబడింది
            </p>
          </div>

          <div className="p-6 space-y-5">
            <div className="bg-emerald-50/60 rounded-2xl p-4 border border-emerald-100 space-y-3 text-sm">
              <div className="flex justify-between items-center">
                <span className="text-slate-500">ఖాతాదారుడు (Customer)</span>
                <span className="font-semibold text-slate-900">
                  {customer.name} (#{customer.customerId})
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">చెల్లించిన మొత్తం (Paid)</span>
                <span className="text-lg font-bold text-emerald-700 tabular-nums">
                  ₹{paymentSuccess.amountPaid.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">మిగిలిన బాకీ (New Balance)</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {paymentSuccess.newBalance < 0
                    ? `-₹${Math.abs(paymentSuccess.newBalance).toLocaleString("en-IN")} (Advance)`
                    : `₹${paymentSuccess.newBalance.toLocaleString("en-IN")}`}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs pt-2.5 border-t border-emerald-200/70">
                <span className="text-slate-400">రసీదు నంబర్ (Ref ID)</span>
                <span className="font-mono text-slate-700">{paymentSuccess.paymentId}</span>
              </div>
            </div>

            <div className="space-y-2.5">
              <a
                href={`/passbook?id=${customer.id}`}
                className="w-full inline-flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white text-sm font-semibold py-3.5 px-4 rounded-2xl shadow-md transition"
              >
                <BookOpen className="w-4 h-4" />
                పాస్‌బుక్ చూడండి (View Passbook)
                <ArrowUpRight className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => setPaymentSuccess(null)}
                className="w-full py-2.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800 transition cursor-pointer"
              >
                మరొక చెల్లింపు చేయండి (Make another payment)
              </button>
            </div>
          </div>
        </div>
        <PolicyFooter />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-indigo-50/40 to-sky-50/60 flex flex-col justify-between antialiased">
      {/* Colourful Top Brand Banner (JioPay / Airtel / PhonePe style) */}
      <div className="bg-gradient-to-r from-indigo-700 via-blue-600 to-cyan-600 text-white pb-20 pt-5 px-4 shadow-md">
        <div className="max-w-[460px] mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center shadow-inner">
              <Tv className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-bold text-sm sm:text-base tracking-tight text-white">
                  {BUSINESS_NAME}
                </h1>
                <BadgeCheck className="w-4 h-4 text-emerald-300 shrink-0" />
              </div>
              <p className="text-[11px] sm:text-xs text-blue-100 font-medium">
                ఆన్‌లైన్ కేబుల్ బిల్లు చెల్లింపు • Instant Bill Pay
              </p>
            </div>
          </div>

          <a
            href={`tel:+91${HELPLINE}`}
            className="inline-flex items-center gap-1.5 bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold px-3 py-1.5 rounded-full transition shrink-0"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>సహాయం</span>
          </a>
        </div>
      </div>

      {/* Floating Main Checkout Card */}
      <div className="max-w-[460px] w-full mx-auto px-4 -mt-14 pb-8 space-y-4">
        <main className="bg-white rounded-3xl shadow-[0_14px_40px_rgba(37,99,235,0.12)] border border-indigo-100/80 overflow-hidden">
          {/* Subscriber Account Strip */}
          <div className="px-5 py-4 bg-gradient-to-r from-indigo-50/90 via-blue-50/70 to-cyan-50/70 border-b border-indigo-100 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700 bg-indigo-100/80 px-2 py-0.5 rounded-full">
                ఖాతాదారుని వివరాలు • Customer
              </span>
              <h2 className="text-lg font-bold text-slate-900 truncate mt-1">
                {customer.name}
              </h2>
              <p className="text-xs text-slate-600 font-medium mt-0.5">
                ID: <span className="font-mono font-semibold text-slate-800">{customer.customerId}</span>
                {customer.mobile ? ` • ${customer.mobile}` : ""}
              </p>
            </div>

            <div className="text-right shrink-0 bg-white px-3.5 py-2 rounded-2xl border border-indigo-100 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                ప్రస్తుత బాకీ (Due)
              </p>
              <p
                className={`text-xl font-extrabold tabular-nums mt-0.5 ${
                  customer.balanceAmount > 0 ? "text-rose-600" : "text-emerald-600"
                }`}
              >
                ₹{customer.balanceAmount.toLocaleString("en-IN")}
              </p>
            </div>
          </div>

          {/* Payment Input & CTA */}
          <div className="p-5 sm:p-6 space-y-5">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="amount-input"
                  className="text-sm font-bold text-slate-800"
                >
                  చెల్లించాల్సిన మొత్తం (Bill Amount)
                </label>
                {customer.balanceAmount > 0 && validAmount !== customer.balanceAmount && (
                  <button
                    type="button"
                    onClick={() => setAmountStr(customer.balanceAmount.toFixed(0))}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 underline underline-offset-2 transition cursor-pointer"
                  >
                    పూర్తి బాకీ ₹{customer.balanceAmount.toLocaleString("en-IN")}
                  </button>
                )}
              </div>

              <div className="relative group">
                <span className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-2xl font-bold text-indigo-500 group-focus-within:text-indigo-700 transition-colors">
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
                  className="w-full pl-11 pr-4 py-3.5 text-3xl font-extrabold tracking-tight tabular-nums text-slate-900 bg-slate-50/70 border-2 border-indigo-200 rounded-2xl focus:outline-none focus:bg-white focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-600 transition"
                />
              </div>

              {validAmount !== null && remainingDue !== null && (
                <div
                  className={`flex items-center gap-2 text-xs font-semibold px-3.5 py-2 rounded-xl border ${
                    remainingDue === 0
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : remainingDue < 0
                      ? "bg-sky-50 text-sky-700 border-sky-200"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {remainingDue === 0
                      ? "పూర్తి బాకీ క్లియర్ అవుతుంది (Full balance cleared)"
                      : remainingDue < 0
                      ? `₹${Math.abs(remainingDue).toLocaleString("en-IN")} అడ్వాన్స్ జమ అవుతుంది (Advance credit)`
                      : `చెల్లింపు తర్వాత మిగిలే బాకీ: ₹${remainingDue.toLocaleString("en-IN")}`}
                  </span>
                </div>
              )}
            </div>

            {payError && (
              <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{payError}</span>
              </div>
            )}

            {/* Vibrant Primary CTA */}
            <button
              type="button"
              disabled={!validAmount || isProcessing}
              onClick={handlePayNow}
              className="w-full flex items-center justify-center gap-2.5 bg-gradient-to-r from-indigo-600 via-blue-600 to-cyan-600 hover:from-indigo-700 hover:via-blue-700 hover:to-cyan-700 active:scale-[0.99] disabled:from-slate-300 disabled:to-slate-300 disabled:text-slate-500 text-white font-bold py-4 px-5 rounded-2xl shadow-lg shadow-blue-600/25 transition-all text-base cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>దయచేసి వేచి ఉండండి... (Processing)</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 opacity-90" />
                  <span className="tabular-nums">
                    ₹{validAmount ? validAmount.toLocaleString("en-IN") : 0} చెల్లించండి • Pay Now
                  </span>
                  <ArrowRight className="w-4 h-4 opacity-90" />
                </>
              )}
            </button>

            {/* Recognizable Payment App Badges for Villagers */}
            <div className="pt-1 space-y-3">
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#5F259F]/10 text-[#5F259F] border border-[#5F259F]/20">
                  PhonePe
                </span>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  Google Pay
                </span>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                  Paytm
                </span>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  BHIM UPI
                </span>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                  <Zap className="w-3.5 h-3.5" />
                  వెంటనే బిల్లు అప్‌డేట్
                </span>
                <a
                  href={`/passbook?id=${customer.id}`}
                  className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-bold transition"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  పాస్‌బుక్ చూడండి
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        </main>

        {/* Trust Strip + Policy Footer */}
        <div className="space-y-2 text-center pt-1">
          <div className="inline-flex items-center gap-2 bg-white/90 px-4 py-2 rounded-full border border-emerald-100 shadow-xs text-[11px] text-slate-600 font-semibold">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>100% సురక్షితమైన చెల్లింపు • 256-bit Secure Checkout</span>
          </div>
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
        <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-sky-50 to-emerald-50 flex items-center justify-center p-6">
          <Loader2 className="w-7 h-7 text-indigo-600 animate-spin" />
        </div>
      }
    >
      <PayContent />
    </Suspense>
  );
}
