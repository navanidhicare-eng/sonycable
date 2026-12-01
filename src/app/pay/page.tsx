"use client";

import React, { Suspense, useEffect, useState, useMemo, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { db } from "@/lib/firebase";
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import {
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  MessageCircle,
  Wallet,
  ArrowRight,
  Info,
  Loader2,
  Lock,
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
        setPayError(verifyData?.error || "Payment verification pending. Please check your passbook.");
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
      setPayError(e?.message || "Verification error. Check your passbook in a moment.");
    } finally {
      setIsProcessing(false);
    }
  }, []);

  useEffect(() => {
    async function loadCustomer() {
      if (!customerParam) {
        setFetchError("కస్టమర్ లింక్ చెల్లదు (Invalid Link). దయచేసి సరైన చెల్లింపు లింక్ తెరవండి.");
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
            name: data.name || "Customer",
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
              name: data.name || "Customer",
              customerId: data.customerId || customerParam,
              mobile: data.mobile || "",
              balanceAmount: Number(data.balanceAmount ?? 0),
            };
          }
        }

        if (!loadedCust) {
          setFetchError("ఖాతా కనుగొనబడలేదు (Customer not found). దయచేసి కేబుల్ ఆపరేటర్‌ను సంప్రదించండి.");
          return;
        }

        setCustomer(loadedCust);
        initAmount(loadedCust, initialAmtParam);

        // If redirected back from Cashfree UPI/app flow with order_id, verify automatically
        if (returnOrderIdParam) {
          await verifyCashfreeOrder(returnOrderIdParam, loadedCust.id);
        }
      } catch (err) {
        console.error("Error fetching customer:", err);
        setFetchError("సర్వర్ కనెక్షన్ సమస్య. దయచేసి కాసేపటి తర్వాత మళ్ళీ ప్రయత్నించండి.");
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
        throw new Error(orderData?.error || "Failed to start payment.");
      }

      if (orderData.provider === "cashfree") {
        const loaded = await loadScript(
          "https://sdk.cashfree.com/js/v3/cashfree.js",
          () => Boolean(window.Cashfree)
        );
        if (!loaded) {
          throw new Error("Could not load Cashfree Checkout. Please check your internet connection.");
        }

        const cashfree = window.Cashfree({
          mode: orderData.environment === "production" ? "production" : "sandbox",
        });

        const result = await cashfree.checkout({
          paymentSessionId: orderData.paymentSessionId,
          redirectTarget: "_modal",
        });

        if (result?.error) {
          setPayError(result.error.message || "Payment was cancelled or failed.");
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

      // Razorpay Checkout (OOPS fallback / switchable via PAYMENT_GATEWAY)
      const loaded = await loadScript(
        "https://checkout.razorpay.com/v1/checkout.js",
        () => Boolean(window.Razorpay)
      );
      if (!loaded) {
        throw new Error("Could not load Razorpay Checkout. Please check your internet connection.");
      }

      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency || "INR",
        name: BUSINESS_NAME,
        description: `Bill Payment • ID: ${customer.customerId}`,
        order_id: orderData.orderId,
        prefill: {
          name: customer.name,
          contact: customer.mobile.replace(/[^0-9]/g, "").slice(-10),
        },
        theme: { color: "#EA580C" },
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
                verifyData?.error || "Payment captured, balance will update automatically shortly."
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
            setPayError(e?.message || "Verification error. Check your passbook in a moment.");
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
      setPayError(err?.message || "Something went wrong.");
      setIsProcessing(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <Loader2 className="w-10 h-10 text-orange-600 animate-spin mb-3" />
        <p className="text-slate-700 font-medium text-sm">సురక్షిత చెల్లింపు పేజీ లోడ్ అవుతోంది...</p>
      </div>
    );
  }

  if (fetchError || !customer) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-red-100 p-6 text-center space-y-4">
          <div className="w-14 h-14 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">చెల్లింపు లింక్ లోపం</h2>
          <p className="text-slate-600 text-sm">{fetchError || "Customer record not found."}</p>
          <a
            href={`https://wa.me/91${HELPLINE}?text=${encodeURIComponent("నమస్కారం, నాకు చెల్లింపు లింక్ పనిచేయడం లేదు.")}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3 px-4 rounded-xl transition"
          >
            <MessageCircle className="w-5 h-5" />
            వాట్సాప్ సపోర్ట్ ({HELPLINE})
          </a>
        </div>
      </div>
    );
  }

  if (paymentSuccess) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-emerald-50 to-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-emerald-200 p-6 text-center space-y-5">
          <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-10 h-10" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">చెల్లింపు విజయవంతమైంది!</h2>
            <p className="text-xs text-slate-500 mt-1">Payment Successful &amp; Balance Updated</p>
          </div>

          <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 text-left space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">కస్టమర్ పేరు:</span>
              <span className="font-bold text-slate-900">{customer.name} ({customer.customerId})</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">చెల్లించిన మొత్తం:</span>
              <span className="font-black text-emerald-600">₹{paymentSuccess.amountPaid.toLocaleString("en-IN")}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">మిగిలిన బాకీ:</span>
              <span className="font-bold text-slate-900">
                {paymentSuccess.newBalance < 0
                  ? `-₹${Math.abs(paymentSuccess.newBalance).toLocaleString("en-IN")} (Advance)`
                  : `₹${paymentSuccess.newBalance.toLocaleString("en-IN")}`}
              </span>
            </div>
            <div className="flex justify-between text-xs pt-1 border-t border-slate-200">
              <span className="text-slate-400">Transaction ID:</span>
              <span className="font-mono text-slate-600">{paymentSuccess.paymentId}</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <a
              href={`/passbook?id=${customer.id}`}
              className="w-full inline-flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 px-4 rounded-xl transition"
            >
              పాస్‌బుక్ రసీదు చూడండి (View Passbook)
              <ExternalLink className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={() => setPaymentSuccess(null)}
              className="w-full py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              మరొక చెల్లింపు చేయండి (Make Another Payment)
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-orange-50 via-slate-50 to-slate-100 py-6 px-4 sm:px-6">
      <div className="max-w-lg mx-auto space-y-5">
        <header className="bg-white rounded-2xl shadow-sm border border-orange-100 p-4 sm:p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white font-black text-xl flex items-center justify-center shadow-md shadow-orange-500/20">
              S
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-extrabold text-slate-900 text-base sm:text-lg leading-tight">
                  {BUSINESS_NAME}
                </h1>
                <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              </div>
              <p className="text-xs text-slate-500 font-medium">
                ఆన్‌లైన్ బిల్ పేమెంట్ పోర్టల్ (PhonePe / GPay / UPI)
              </p>
            </div>
          </div>
        </header>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-300 uppercase tracking-wider font-semibold">ఖాతాదారుని వివరాలు</p>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight mt-0.5">{customer.name}</h2>
              <div className="flex items-center gap-2 mt-1">
                <span className="bg-white/10 text-white font-mono text-xs px-2 py-0.5 rounded">
                  ID: {customer.customerId}
                </span>
                {customer.mobile && <span className="text-xs text-slate-300">• {customer.mobile}</span>}
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-300 uppercase tracking-wider font-semibold">ప్రస్తుత బకాయి</p>
              <p className={`text-2xl sm:text-3xl font-black mt-0.5 ${customer.balanceAmount > 0 ? "text-rose-400" : "text-emerald-400"}`}>
                ₹{customer.balanceAmount.toLocaleString("en-IN")}
              </p>
              <span className="text-[11px] text-slate-300">
                {customer.balanceAmount > 0 ? "Pending Due" : customer.balanceAmount < 0 ? "Advance" : "All Clear"}
              </span>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <label htmlFor="amount-input" className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-orange-600" />
                చెల్లించదలచిన మొత్తం (Amount):
              </label>
              <span className="text-xs text-slate-500 font-medium">మార్చుకోవచ్చు (Editable)</span>
            </div>

            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-2xl font-black text-slate-500">
                ₹
              </div>
              <input
                id="amount-input"
                type="number"
                inputMode="decimal"
                min={MIN_AMOUNT}
                max={MAX_AMOUNT}
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9.]/g, ""))}
                placeholder="Enter amount..."
                className="w-full pl-10 pr-24 py-3.5 text-2xl font-black text-slate-900 bg-slate-50 border-2 border-orange-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-orange-500/10 focus:border-orange-500 transition"
              />
              {customer.balanceAmount > 0 && (
                <div className="absolute inset-y-0 right-0 pr-3 flex items-center">
                  <button
                    type="button"
                    onClick={() => setAmountStr(customer.balanceAmount.toFixed(0))}
                    className="text-xs bg-orange-100 hover:bg-orange-200 text-orange-800 font-bold px-2.5 py-1.5 rounded-lg transition"
                  >
                    Full Due
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { label: "పూర్తి బాకీ", val: customer.balanceAmount > 0 ? customer.balanceAmount : null },
                { label: "₹500", val: 500 },
                { label: "₹300", val: 300 },
                { label: "₹200", val: 200 },
                { label: "₹100", val: 100 },
              ]
                .filter((c) => c.val !== null && c.val > 0)
                .map((chip, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setAmountStr(chip.val!.toString())}
                    className={`text-xs font-bold px-3 py-1.5 rounded-lg border transition ${
                      validAmount === chip.val
                        ? "bg-orange-600 text-white border-orange-600 shadow-sm"
                        : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
            </div>

            {validAmount !== null && remainingDue !== null && (
              <div
                className={`p-3 rounded-xl border flex items-center justify-between text-xs font-semibold ${
                  remainingDue <= 0
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-amber-50 text-amber-900 border-amber-200"
                }`}
              >
                <div className="flex items-center gap-2">
                  {remainingDue <= 0 ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                  ) : (
                    <Info className="w-4 h-4 text-amber-600 flex-shrink-0" />
                  )}
                  <span>
                    {remainingDue === 0
                      ? "పూర్తి బాకీ క్లియర్ అవుతుంది (Balance Cleared)"
                      : remainingDue < 0
                      ? `అడ్వాన్స్ క్రెడిట్: ₹${Math.abs(remainingDue).toLocaleString("en-IN")}`
                      : `చెల్లింపు తర్వాత మిగిలే బాకీ: ₹${remainingDue.toLocaleString("en-IN")}`}
                  </span>
                </div>
                <span className="font-mono bg-white/60 px-2 py-0.5 rounded">
                  Paying ₹{validAmount.toLocaleString("en-IN")}
                </span>
              </div>
            )}

            {payError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{payError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={!validAmount || isProcessing}
              onClick={handlePayNow}
              className="w-full flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:bg-slate-300 text-white font-bold py-4 px-5 rounded-xl shadow-md transition text-base"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>చెల్లింపు ప్రారంభమవుతోంది...</span>
                </>
              ) : (
                <>
                  <span>Pay ₹{validAmount ? validAmount.toLocaleString("en-IN") : 0} Now (PhonePe / GPay / UPI)</span>
                  <ArrowRight className="w-5 h-5" />
                </>
              )}
            </button>

            <div className="flex items-center justify-center gap-4 text-xs text-slate-500 pt-1">
              <a
                href={`/passbook?id=${customer.id}`}
                className="hover:text-slate-800 underline inline-flex items-center gap-1"
              >
                పాస్‌బుక్ చూడండి (View Passbook)
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>

        <footer className="text-center text-xs text-slate-500 space-y-1 py-2">
          <div className="flex items-center justify-center gap-1.5 text-slate-600 font-semibold">
            <Lock className="w-3.5 h-3.5 text-emerald-600" />
            <span>256-bit Encrypted Online Checkout • Instant Balance Update</span>
          </div>
          <PolicyFooter />
        </footer>
      </div>
    </div>
  );
}

export default function PayPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <Loader2 className="w-10 h-10 text-orange-600 animate-spin" />
        </div>
      }
    >
      <PayContent />
    </Suspense>
  );
}
