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
        setPayError(verifyData?.error || "Payment verification is pending. Please check your passbook.");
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
          setFetchError("Subscriber account not found. Please contact support for an updated link.");
          return;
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
        name: BUSINESS_NAME,
        description: `Account #${customer.customerId}`,
        order_id: orderData.orderId,
        prefill: {
          name: customer.name,
          contact: customer.mobile.replace(/[^0-9]/g, "").slice(-10),
        },
        theme: { color: "#0F172A" },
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
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-6">
        <div className="flex items-center gap-3 text-slate-600 text-sm font-medium">
          <Loader2 className="w-5 h-5 text-slate-900 animate-spin" />
          <span>Loading secure billing portal...</span>
        </div>
      </div>
    );
  }

  if (fetchError || !customer) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-between p-6">
        <div />
        <div className="max-w-md w-full bg-white rounded-2xl shadow-sm border border-slate-200 p-8 text-center space-y-5">
          <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-slate-900">Unable to Open Payment Link</h2>
            <p className="text-slate-500 text-sm leading-relaxed">{fetchError}</p>
          </div>
          <a
            href={`tel:+91${HELPLINE}`}
            className="w-full inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium py-3 px-4 rounded-xl transition"
          >
            <Phone className="w-4 h-4" />
            Contact Support (+91 {HELPLINE})
          </a>
        </div>
        <PolicyFooter />
      </div>
    );
  }

  if (paymentSuccess) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-between py-10 px-4">
        <div />
        <div className="max-w-md w-full bg-white rounded-2xl shadow-[0_8px_30px_rgb(15,23,42,0.06)] border border-slate-200/80 p-7 space-y-6">
          <div className="text-center space-y-2.5">
            <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto border border-emerald-100">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-slate-900">
              Payment Confirmed
            </h2>
            <p className="text-xs text-slate-500">
              Your subscriber ledger has been updated automatically.
            </p>
          </div>

          <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200/80 space-y-3 text-sm">
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Subscriber</span>
              <span className="font-medium text-slate-900">
                {customer.name} (#{customer.customerId})
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Amount Paid</span>
              <span className="font-semibold text-emerald-600 tabular-nums">
                ₹{paymentSuccess.amountPaid.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Updated Balance</span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {paymentSuccess.newBalance < 0
                  ? `-₹${Math.abs(paymentSuccess.newBalance).toLocaleString("en-IN")} (Advance)`
                  : `₹${paymentSuccess.newBalance.toLocaleString("en-IN")}`}
              </span>
            </div>
            <div className="flex justify-between items-center text-xs pt-2.5 border-t border-slate-200/80">
              <span className="text-slate-400">Reference ID</span>
              <span className="font-mono text-slate-600">{paymentSuccess.paymentId}</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <a
              href={`/passbook?id=${customer.id}`}
              className="w-full inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium py-3.5 px-4 rounded-xl transition"
            >
              View Digital Passbook
              <ArrowUpRight className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={() => setPaymentSuccess(null)}
              className="w-full py-2 text-xs font-medium text-slate-500 hover:text-slate-900 transition"
            >
              Make another payment
            </button>
          </div>
        </div>
        <PolicyFooter />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between py-8 px-4 sm:px-6 antialiased">
      <div className="max-w-[440px] w-full mx-auto space-y-6 my-auto">
        {/* Minimal Enterprise Header */}
        <header className="flex items-center justify-between px-1">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-sm">
              <Tv className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-semibold text-slate-900 text-sm tracking-tight">
                  {BUSINESS_NAME}
                </h1>
                <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              </div>
              <p className="text-[11px] text-slate-500">Billing &amp; Subscriber Portal</p>
            </div>
          </div>

          <a
            href={`tel:+91${HELPLINE}`}
            className="text-[11px] font-medium text-slate-500 hover:text-slate-900 transition"
          >
            Support
          </a>
        </header>

        {/* Main Checkout Card */}
        <main className="bg-white rounded-2xl shadow-[0_8px_30px_rgb(15,23,42,0.05)] border border-slate-200/90 overflow-hidden">
          {/* Account Summary Bar */}
          <div className="px-6 py-5 bg-slate-50/70 border-b border-slate-200/80 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Subscriber Account
              </p>
              <h2 className="text-base font-semibold text-slate-900 truncate mt-0.5">
                {customer.name}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono">
                ID: {customer.customerId}
                {customer.mobile ? ` • ${customer.mobile}` : ""}
              </p>
            </div>

            <div className="text-right shrink-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Total Due
              </p>
              <p
                className={`text-xl font-bold tabular-nums mt-0.5 ${
                  customer.balanceAmount > 0 ? "text-slate-900" : "text-emerald-600"
                }`}
              >
                ₹{customer.balanceAmount.toLocaleString("en-IN")}
              </p>
            </div>
          </div>

          {/* Payment Input & CTA */}
          <div className="p-6 space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="amount-input"
                  className="text-xs font-medium text-slate-600"
                >
                  Payment Amount
                </label>
                {customer.balanceAmount > 0 && validAmount !== customer.balanceAmount && (
                  <button
                    type="button"
                    onClick={() => setAmountStr(customer.balanceAmount.toFixed(0))}
                    className="text-xs font-medium text-slate-500 hover:text-slate-900 underline underline-offset-2 transition"
                  >
                    Reset to ₹{customer.balanceAmount.toLocaleString("en-IN")}
                  </button>
                )}
              </div>

              <div className="relative group">
                <span className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-2xl font-medium text-slate-400 group-focus-within:text-slate-900 transition-colors">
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
                  className="w-full pl-10 pr-4 py-3.5 text-3xl font-semibold tracking-tight tabular-nums text-slate-900 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition"
                />
              </div>

              {validAmount !== null && remainingDue !== null && (
                <div className="flex items-center justify-between text-xs text-slate-500 pt-0.5">
                  <span>
                    {remainingDue === 0
                      ? "Settles full outstanding balance"
                      : remainingDue < 0
                      ? `Includes ₹${Math.abs(remainingDue).toLocaleString("en-IN")} advance credit`
                      : `Remaining due after payment: ₹${remainingDue.toLocaleString("en-IN")}`}
                  </span>
                </div>
              )}
            </div>

            {payError && (
              <div className="p-3 rounded-xl bg-red-50/80 border border-red-200/80 text-red-700 text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{payError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={!validAmount || isProcessing}
              onClick={handlePayNow}
              className="w-full flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 active:scale-[0.99] disabled:bg-slate-200 disabled:text-slate-400 text-white font-medium py-3.5 px-5 rounded-xl shadow-sm transition-all text-sm cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Processing securely...</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 opacity-80" />
                  <span className="tabular-nums">
                    Pay ₹{validAmount ? validAmount.toLocaleString("en-IN") : 0}
                  </span>
                  <ArrowRight className="w-4 h-4 opacity-80" />
                </>
              )}
            </button>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
              <span>UPI • PhonePe • GPay • Paytm • Cards</span>
              <a
                href={`/passbook?id=${customer.id}`}
                className="text-slate-600 hover:text-slate-900 font-medium inline-flex items-center gap-0.5 transition"
              >
                Passbook
                <ArrowUpRight className="w-3 h-3" />
              </a>
            </div>
          </div>
        </main>

        {/* Subtle Security & Policy Footer */}
        <div className="space-y-1 text-center">
          <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 font-medium">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>256-bit TLS Encrypted • Instant Ledger Reconciliation</span>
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
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
          <Loader2 className="w-6 h-6 text-slate-900 animate-spin" />
        </div>
      }
    >
      <PayContent />
    </Suspense>
  );
}
