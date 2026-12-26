"use client";

import React, { Suspense, useEffect, useState, useMemo, useCallback, useRef } from "react";
import { useSearchParams } from "next/navigation";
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
  Download,
  RefreshCw,
  LogOut,
  Zap,
  Calendar,
  X,
  Copy,
  Check,
} from "lucide-react";
import { PolicyFooter } from "@/components/policy-footer";
import { CustomerLookupCard } from "@/components/customer-app/CustomerLookupCard";
import { CustomerSupportTab } from "@/components/customer-app/CustomerSupportTab";
import { CustomerPromoBanner } from "@/components/customer-app/CustomerPromoBanner";

const DEFAULT_BUSINESS_NAME = "CableKhata Billing";
const DEFAULT_HELPLINE = "9010737882";
const MIN_AMOUNT = 1;
const MAX_AMOUNT = 50000;
const STORAGE_CUSTOMER_KEY = "ck_customer_doc_id";
const STORAGE_TOKEN_KEY = "ck_customer_token";
const STORAGE_PENDING_ORDER_KEY = "ck_pending_cashfree_order";
const PENDING_ORDER_MAX_AGE_MS = 30 * 60 * 1000;

function clearPendingCashfreeOrder() {
  try {
    localStorage.removeItem(STORAGE_PENDING_ORDER_KEY);
  } catch {}
}

function readPendingCashfreeOrder(customerDocId: string): {
  orderId: string;
  mode?: string;
  packageId?: string;
} | null {
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_ORDER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed?.orderId ||
      String(parsed.customerDocId || "") !== customerDocId ||
      Date.now() - Number(parsed.savedAt || 0) > PENDING_ORDER_MAX_AGE_MS
    ) {
      localStorage.removeItem(STORAGE_PENDING_ORDER_KEY);
      return null;
    }
    return {
      orderId: String(parsed.orderId),
      mode: parsed.mode ? String(parsed.mode) : undefined,
      packageId: parsed.packageId ? String(parsed.packageId) : undefined,
    };
  } catch {
    return null;
  }
}

interface CustomerRecord {
  id: string;
  name: string;
  customerId: string;
  mobile: string;
  stbId: string;
  packageName: string;
  customerType: string;
  balanceAmount: number;
  expiryDate: Date | null;
  adminId?: string;
}

interface NxtPackageOption {
  id: string;
  name: string;
  price: number;
  description: string;
  isHd: boolean;
}

interface PaymentSuccessState {
  orderId?: string;
  paymentId: string;
  amountPaid: number;
  platformFee?: number;
  grossAmount?: number;
  newBalance: number;
  nxtActivated?: boolean;
  nxtQueued?: boolean;
  nxtMessage?: string;
  validity?: string;
}

declare global {
  interface Window {
    Razorpay: any;
    Cashfree: any;
  }
}

function parseDateVal(val: any): Date | null {
  if (!val) return null;
  if (typeof val?.toDate === "function") return val.toDate();
  if (val instanceof Date) return val;
  if (typeof val === "string") {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function computeQuote(currentBalance: number, packagePrice: number) {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const pendingDue = round2(Math.max(0, currentBalance));
  const advanceCredit = round2(Math.max(0, -currentBalance));
  const payableAmount = round2(Math.max(0, pendingDue + packagePrice - advanceCredit));
  return { pendingDue, advanceCredit, packagePrice: round2(packagePrice), payableAmount };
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
  const urlCustomerParam = searchParams.get("id")?.trim() || "";
  const urlTokenParam = searchParams.get("token")?.trim() || "";
  const initialAmtParam = searchParams.get("amt")?.trim() || "";
  const returnOrderIdParam = searchParams.get("order_id")?.trim() || "";
  const returnModeParam = searchParams.get("mode")?.trim() || "";
  const returnPkgParam = searchParams.get("pkg")?.trim() || "";

  const [activeCustomerId, setActiveCustomerId] = useState<string>(urlCustomerParam);
  const [customerToken, setCustomerToken] = useState<string>(urlTokenParam);
  const customerTokenRef = useRef<string>(urlTokenParam);
  const verifyingOrderRef = useRef<boolean>(false);
  const [needsLookup, setNeedsLookup] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [customer, setCustomer] = useState<CustomerRecord | null>(null);
  const [nxtPackages, setNxtPackages] = useState<NxtPackageOption[]>([]);
  const [selectedPkgId, setSelectedPkgId] = useState<string>("");
  const [payMode, setPayMode] = useState<"recharge" | "due_only">("due_only");
  const [tvConfirmedOn, setTvConfirmedOn] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<"pay" | "support">("pay");

  const [fetchError, setFetchError] = useState<string | null>(null);
  const [amountStr, setAmountStr] = useState<string>("");
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [paymentSuccess, setPaymentSuccess] = useState<PaymentSuccessState | null>(null);
  const [businessName, setBusinessName] = useState<string>(DEFAULT_BUSINESS_NAME);
  const [helpline, setHelpline] = useState<string>(DEFAULT_HELPLINE);
  const [customerPlatformFee, setCustomerPlatformFee] = useState<{
    feeType: "PERCENTAGE" | "FLAT";
    feeValue: number;
  }>({ feeType: "PERCENTAGE", feeValue: 0 });
  const [nxtRenewal, setNxtRenewal] = useState<{
    action: "RECHARGE" | "RENEWAL" | "LOCKED";
    allowed: boolean;
    daysRemaining: number;
  }>({ action: "RECHARGE", allowed: true, daysRemaining: 0 });

  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(true);
  const [installDismissed, setInstallDismissed] = useState<boolean>(false);
  const [showInstallGuide, setShowInstallGuide] = useState<boolean>(false);
  const [copiedInstallUrl, setCopiedInstallUrl] = useState<boolean>(false);
  const [deviceInfo, setDeviceInfo] = useState<{ isIos: boolean; isInApp: boolean }>({
    isIos: false,
    isInApp: false,
  });

  // Register Service Worker & capture PWA install prompt
  // Register Service Worker, detect standalone/in-app browser & capture PWA install prompt
  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => { });
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const standalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      (window.navigator as any).standalone === true;
    setIsStandalone(Boolean(standalone));

    const ua = navigator.userAgent || "";
    const isIos = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
    const isInApp = /FBAN|FBAV|Instagram|WhatsApp|Line|MicroMessenger|wv\)/i.test(ua);
    setDeviceInfo({ isIos, isInApp });

    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const installedHandler = () => {
      setIsStandalone(true);
      setInstallPrompt(null);
      setShowInstallGuide(false);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", installedHandler);
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", installedHandler);
    };
  }, []);

  // Resolve customer ID from URL or localStorage session
  useEffect(() => {
    if (urlCustomerParam) {
      try {
        localStorage.setItem(STORAGE_CUSTOMER_KEY, urlCustomerParam);
        if (urlTokenParam) {
          localStorage.setItem(STORAGE_TOKEN_KEY, urlTokenParam);
        }
      } catch { }
      setActiveCustomerId(urlCustomerParam);
      if (urlTokenParam) {
        customerTokenRef.current = urlTokenParam;
        setCustomerToken(urlTokenParam);
      }
      setNeedsLookup(false);
    } else {
      let saved = "";
      let savedToken = "";
      try {
        saved = localStorage.getItem(STORAGE_CUSTOMER_KEY) || "";
        savedToken = localStorage.getItem(STORAGE_TOKEN_KEY) || "";
      } catch { }
      if (saved) {
        customerTokenRef.current = savedToken;
        setCustomerToken(savedToken);
        setActiveCustomerId(saved);
        setNeedsLookup(false);
      } else {
        setNeedsLookup(true);
        setLoading(false);
      }
    }
  }, [urlCustomerParam, urlTokenParam]);

  const verifyCashfreeOrder = useCallback(
    async (
      orderId: string,
      customerDocId: string,
      mode?: string,
      pkgId?: string,
      options?: { silentIfUnpaid?: boolean }
    ): Promise<boolean> => {
      if (verifyingOrderRef.current) return false;
      verifyingOrderRef.current = true;
      setIsProcessing(true);
      if (!options?.silentIfUnpaid) {
        setPayError(null);
      }
      try {
        const verifyRes = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: "cashfree",
            orderId,
            customerDocId,
            mode: mode || undefined,
            packageId: pkgId || undefined,
          }),
        });
        const verifyData = await verifyRes.json();
        if (!verifyRes.ok || !verifyData?.success) {
          const errMsg = String(verifyData?.error || "");
          const isStillUnpaid =
            /status is "(CREATED|ACTIVE|PENDING)"/i.test(errMsg) ||
            /cancelled or expired/i.test(errMsg);
          if (/cancelled or expired/i.test(errMsg)) {
            clearPendingCashfreeOrder();
          }
          if (!options?.silentIfUnpaid || !isStillUnpaid) {
            setPayError(
              errMsg || "Payment verification is pending. Please check your passbook."
            );
          }
        } else {
          clearPendingCashfreeOrder();
          setCustomer((prev) => {
            if (!prev) return prev;
            const nextExp = verifyData.validity
              ? new Date(`${verifyData.validity}T23:59:59`)
              : prev.expiryDate;
            return {
              ...prev,
              balanceAmount: verifyData.newBalance,
              expiryDate: nextExp && !isNaN(nextExp.getTime()) ? nextExp : prev.expiryDate,
            };
          });
          setPaymentSuccess({
            orderId,
            paymentId: verifyData.paymentId,
            amountPaid: verifyData.amountPaid,
            platformFee: Number(verifyData.customerPlatformFee ?? 0),
            grossAmount: Number(verifyData.grossAmount ?? verifyData.amountPaid),
            newBalance: verifyData.newBalance,
            nxtActivated: verifyData.nxtActivated,
            nxtQueued: Boolean(verifyData.nxtQueued),
            nxtMessage: verifyData.nxtMessage,
            validity: verifyData.validity,
          });
          return true;
        }
        return false;
      } catch (e: any) {
        if (!options?.silentIfUnpaid) {
          setPayError(e?.message || "Unable to verify payment right now. Please check your passbook.");
        }
        return false;
      } finally {
        verifyingOrderRef.current = false;
        setIsProcessing(false);
      }
    },
    []
  );

  // When customer switches back from PhonePe / GPay app on mobile, auto-reconcile any pending Cashfree order
  useEffect(() => {
    if (!customer?.id || paymentSuccess) return;
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const pending = readPendingCashfreeOrder(customer.id);
      if (!pending) return;
      verifyCashfreeOrder(
        pending.orderId,
        customer.id,
        pending.mode,
        pending.packageId,
        { silentIfUnpaid: true }
      );
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [customer?.id, paymentSuccess, verifyCashfreeOrder]);

  // While a paid order is processing sequentially in the NXT queue, lightly poll up to 5 times (20s)
  // so the customer sees live Processing -> Activated confirmation without leaving the screen.
  useEffect(() => {
    if (
      !customer?.id ||
      !paymentSuccess?.orderId ||
      !paymentSuccess?.nxtQueued ||
      paymentSuccess?.nxtActivated
    ) {
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const timer = setInterval(async () => {
      if (cancelled || attempts >= 5) {
        clearInterval(timer);
        return;
      }
      attempts += 1;
      try {
        const res = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: "cashfree",
            orderId: paymentSuccess.orderId,
            customerDocId: customer.id,
          }),
        });
        const data = await res.json();
        if (!cancelled && res.ok && data?.success) {
          if (data.nxtActivated || !data.nxtQueued) {
            setPaymentSuccess({
              orderId: paymentSuccess.orderId,
              paymentId: data.paymentId || paymentSuccess.paymentId,
              amountPaid: data.amountPaid ?? paymentSuccess.amountPaid,
              newBalance: data.newBalance ?? paymentSuccess.newBalance,
              nxtActivated: Boolean(data.nxtActivated),
              nxtQueued: Boolean(data.nxtQueued),
              nxtMessage: data.nxtMessage || paymentSuccess.nxtMessage,
              validity: data.validity || paymentSuccess.validity,
            });
            if (data.validity) {
              const nextExp = new Date(`${data.validity}T23:59:59`);
              if (!isNaN(nextExp.getTime())) {
                setCustomer((prev) =>
                  prev
                    ? { ...prev, balanceAmount: data.newBalance ?? prev.balanceAmount, expiryDate: nextExp }
                    : prev
                );
              }
            }
          }
        }
      } catch {
        // ignore transient poll error
      }
    }, 4000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    customer?.id,
    paymentSuccess?.orderId,
    paymentSuccess?.nxtQueued,
    paymentSuccess?.nxtActivated,
    paymentSuccess?.paymentId,
    paymentSuccess?.amountPaid,
    paymentSuccess?.newBalance,
    paymentSuccess?.nxtMessage,
    paymentSuccess?.validity,
  ]);

  useEffect(() => {
    let cancelled = false;
    async function loadCustomer() {
      if (!activeCustomerId) return;

      try {
        setLoading(true);
        setFetchError(null);

        const portalHeaders: Record<string, string> = {};
        const tokenToSend = customerTokenRef.current;
        if (tokenToSend) {
          portalHeaders["x-customer-token"] = tokenToSend;
        }
        const portalRes = await fetch(
          `/api/customer/portal?id=${encodeURIComponent(activeCustomerId)}`,
          { headers: portalHeaders }
        );
        const contentType = portalRes.headers.get("content-type") || "";
        const portalData = contentType.includes("application/json")
          ? await portalRes.json()
          : null;
        if (cancelled) return;

        if (portalRes.status === 401) {
          try {
            localStorage.removeItem(STORAGE_CUSTOMER_KEY);
            localStorage.removeItem(STORAGE_TOKEN_KEY);
          } catch { }
          customerTokenRef.current = "";
          setCustomerToken("");
          setActiveCustomerId("");
          setNeedsLookup(true);
          return;
        }

        if (!portalRes.ok || !portalData?.customer) {
          setFetchError(
            portalData?.error || "Subscriber account not found. Please contact our helpline."
          );
          return;
        }
        if (portalData.actionToken) {
          const tok = String(portalData.actionToken);
          customerTokenRef.current = tok;
          setCustomerToken(tok);
          try {
            localStorage.setItem(STORAGE_TOKEN_KEY, tok);
          } catch { }
        }

        const c = portalData.customer;
        const loadedCust: CustomerRecord = {
          id: String(c.id),
          name: String(c.name || "Subscriber"),
          customerId: String(c.customerId || activeCustomerId),
          mobile: String(c.mobile || ""),
          stbId: String(c.stbId || "").trim(),
          packageName: String(c.packageName || "").trim(),
          customerType: String(c.customerType || "CABLE").toUpperCase(),
          balanceAmount: Number(c.balanceAmount ?? 0),
          expiryDate: parseDateVal(c.expiryDate),
          adminId: String(c.adminId || ""),
        };

        if (portalData.businessName) setBusinessName(String(portalData.businessName));
        if (portalData.helpline) setHelpline(String(portalData.helpline));
        if (portalData.customerPlatformFee && typeof portalData.customerPlatformFee === "object") {
          const ft =
            String(portalData.customerPlatformFee.feeType || "").toUpperCase() === "FLAT"
              ? "FLAT"
              : "PERCENTAGE";
          const fv = Number(portalData.customerPlatformFee.feeValue ?? 0);
          setCustomerPlatformFee({
            feeType: ft,
            feeValue: Number.isFinite(fv) && fv > 0 ? fv : 0,
          });
        } else {
          setCustomerPlatformFee({ feeType: "PERCENTAGE", feeValue: 0 });
        }

        if (portalData.nxtRenewal && typeof portalData.nxtRenewal === "object") {
          const act = String(portalData.nxtRenewal.action || "RECHARGE").toUpperCase();
          setNxtRenewal({
            action: act === "LOCKED" ? "LOCKED" : act === "RENEWAL" ? "RENEWAL" : "RECHARGE",
            allowed: portalData.nxtRenewal.allowed !== false,
            daysRemaining: Number(portalData.nxtRenewal.daysRemaining ?? 0),
          });
        }

        const pkgs: NxtPackageOption[] = Array.isArray(portalData.packages)
          ? portalData.packages
          : [];
        setNxtPackages(pkgs);
        if (pkgs.length > 0) {
          const matched = pkgs.find(
            (p) => p.name.toLowerCase() === loadedCust.packageName.toLowerCase()
          );
          const defaultPkg = matched || pkgs[0];
          setSelectedPkgId(defaultPkg.id);
          const isLocked = portalData.nxtRenewal?.action === "LOCKED";
          setPayMode(isLocked ? "due_only" : "recharge");
        }

        setCustomer(loadedCust);
        const parsedInitial = parseFloat(initialAmtParam);
        if (!isNaN(parsedInitial) && parsedInitial >= MIN_AMOUNT && parsedInitial <= MAX_AMOUNT) {
          setAmountStr(parsedInitial.toFixed(0));
          setPayMode("due_only");
        } else if (loadedCust.balanceAmount > 0) {
          setAmountStr(loadedCust.balanceAmount.toFixed(0));
        } else {
          setAmountStr("300");
        }

        if (returnOrderIdParam) {
          await verifyCashfreeOrder(
            returnOrderIdParam,
            loadedCust.id,
            returnModeParam,
            returnPkgParam
          );
        } else {
          const pending = readPendingCashfreeOrder(loadedCust.id);
          if (pending) {
            await verifyCashfreeOrder(
              pending.orderId,
              loadedCust.id,
              pending.mode,
              pending.packageId,
              { silentIfUnpaid: true }
            );
          }
        }
      } catch (err) {
        console.error("Error fetching customer:", err);
        setFetchError("Unable to reach billing servers. Please try again in a moment.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadCustomer();
    return () => {
      cancelled = true;
    };
  }, [
    activeCustomerId,
    initialAmtParam,
    returnOrderIdParam,
    returnModeParam,
    returnPkgParam,
    verifyCashfreeOrder,
  ]);

  const selectedPackage = useMemo(
    () => nxtPackages.find((p) => p.id === selectedPkgId) || null,
    [nxtPackages, selectedPkgId]
  );

  const rechargeQuote = useMemo(() => {
    if (!customer || !selectedPackage) return null;
    return computeQuote(customer.balanceAmount, selectedPackage.price);
  }, [customer, selectedPackage]);

  const validAmount = useMemo(() => {
    if (payMode === "recharge" && rechargeQuote) {
      return rechargeQuote.payableAmount >= MIN_AMOUNT ? rechargeQuote.payableAmount : null;
    }
    const num = parseFloat(amountStr);
    if (isNaN(num) || num < MIN_AMOUNT) return null;
    if (num > MAX_AMOUNT) return MAX_AMOUNT;
    return Math.round(num * 100) / 100;
  }, [payMode, rechargeQuote, amountStr]);

  const remainingDue = useMemo(() => {
    if (!customer || validAmount === null) return null;
    return Math.round((customer.balanceAmount - validAmount) * 100) / 100;
  }, [customer, validAmount]);

  const platformFeeAmount = useMemo(() => {
    if (validAmount === null || customerPlatformFee.feeValue <= 0) return 0;
    const raw =
      customerPlatformFee.feeType === "PERCENTAGE"
        ? (validAmount * customerPlatformFee.feeValue) / 100
        : customerPlatformFee.feeValue;
    return Math.round(raw * 100) / 100;
  }, [validAmount, customerPlatformFee]);

  const totalPayableWithFee = useMemo(() => {
    if (validAmount === null) return null;
    return Math.round((validAmount + platformFeeAmount) * 100) / 100;
  }, [validAmount, platformFeeAmount]);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
    if (installPrompt) {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallPrompt(null);
      if (choice?.outcome === "accepted") {
        setIsStandalone(true);
      }
      return;
    }
    setShowInstallGuide(true);
  };

  const handleCopyInstallUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedInstallUrl(true);
      setTimeout(() => setCopiedInstallUrl(false), 2000);
    } catch {}
  };

  const handleSwitchAccount = () => {
    try {
      localStorage.removeItem(STORAGE_CUSTOMER_KEY);
      localStorage.removeItem(STORAGE_TOKEN_KEY);
    } catch { }
    setCustomer(null);
    setActiveCustomerId("");
    customerTokenRef.current = "";
    setCustomerToken("");
    setNeedsLookup(true);
  };

  const handlePayNow = async () => {
    if (!customer || !validAmount) return;
    setPayError(null);
    setIsProcessing(true);

    try {
      const orderHeaders: Record<string, string> = { "Content-Type": "application/json" };
      if (customerToken) {
        orderHeaders["x-customer-token"] = customerToken;
      }
      const orderRes = await fetch("/api/payments/create-order", {
        method: "POST",
        headers: orderHeaders,
        body: JSON.stringify({
          customerDocId: customer.id,
          amount: validAmount,
          mode: payMode,
          packageId: payMode === "recharge" ? selectedPkgId : undefined,
          actionToken: customerToken || undefined,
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

        try {
          localStorage.setItem(
            STORAGE_PENDING_ORDER_KEY,
            JSON.stringify({
              orderId: orderData.orderId,
              customerDocId: customer.id,
              mode: payMode,
              packageId: payMode === "recharge" ? selectedPkgId : "",
              savedAt: Date.now(),
            })
          );
        } catch {}

        const result = await cashfree.checkout({
          paymentSessionId: orderData.paymentSessionId,
          redirectTarget: "_modal",
        });

        if (result?.error) {
          // Verify quietly once in case UPI app completed payment right as user closed modal
          const confirmed = await verifyCashfreeOrder(
            orderData.orderId,
            customer.id,
            payMode,
            payMode === "recharge" ? selectedPkgId : undefined,
            { silentIfUnpaid: true }
          );
          if (!confirmed) {
            setPayError(result.error.message || "Payment was cancelled.");
          }
          setIsProcessing(false);
          return;
        }

        await verifyCashfreeOrder(
          orderData.orderId,
          customer.id,
          payMode,
          payMode === "recharge" ? selectedPkgId : undefined,
          { silentIfUnpaid: !result?.paymentDetails }
        );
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
        description:
          payMode === "recharge" && selectedPackage
            ? `${selectedPackage.name} • #${customer.customerId}`
            : `Account #${customer.customerId}`,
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
                mode: payMode,
                packageId: payMode === "recharge" ? selectedPkgId : undefined,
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
                nxtActivated: verifyData.nxtActivated,
                nxtMessage: verifyData.nxtMessage,
                validity: verifyData.validity,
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

  if (needsLookup && !activeCustomerId) {
    return (
      <CustomerLookupCard
        onSuccess={(docId, accessToken) => {
          try {
            localStorage.setItem(STORAGE_CUSTOMER_KEY, docId);
            if (accessToken) localStorage.setItem(STORAGE_TOKEN_KEY, accessToken);
          } catch { }
          setNeedsLookup(false);
          if (accessToken) {
            customerTokenRef.current = accessToken;
            setCustomerToken(accessToken);
          }
          setActiveCustomerId(docId);
        }}
      />
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-orange-50/60 via-white to-slate-50 flex items-start justify-center pt-20 px-4">
        <div className="bg-white px-6 py-4 rounded-2xl shadow-sm border border-orange-100 flex items-center gap-3 text-slate-700 text-sm font-medium">
          <Loader2 className="w-5 h-5 text-orange-500 animate-spin" />
          <span>Loading your TV account...</span>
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
              <h2 className="text-lg font-bold text-slate-900">Unable to Open Account</h2>
              <p className="text-slate-600 text-sm leading-relaxed">{fetchError}</p>
            </div>
            <button
              type="button"
              onClick={handleSwitchAccount}
              className="w-full py-2.5 text-xs font-semibold text-orange-600 border border-orange-200 rounded-xl hover:bg-orange-50"
            >
              Login with Customer ID &amp; Mobile
            </button>
            <a
              href={`tel:+91${helpline}`}
              className="w-full inline-flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold py-3.5 px-4 rounded-xl shadow-sm transition"
            >
              <Phone className="w-4 h-4" />
              Call Support (+91 {helpline})
            </a>
          </div>
          <PolicyFooter businessName={businessName} helpline={helpline} />
        </div>
      </div>
    );
  }

  if (paymentSuccess) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-orange-50/50 via-white to-slate-50 px-4 pt-6 sm:pt-10 pb-10">
        <div className="max-w-md w-full mx-auto space-y-5">
          <div className="bg-white rounded-2xl shadow-[0_12px_35px_rgba(15,23,42,0.08)] border border-slate-200 overflow-hidden">
            <div
              className={`px-6 py-6 text-center text-white space-y-2 ${
                paymentSuccess.nxtQueued && !paymentSuccess.nxtActivated
                  ? "bg-gradient-to-r from-amber-600 to-orange-600"
                  : "bg-gradient-to-r from-emerald-600 to-teal-600"
              }`}
            >
              <div className="w-12 h-12 bg-white/20 rounded-full flex items-center justify-center mx-auto">
                {paymentSuccess.nxtQueued && !paymentSuccess.nxtActivated ? (
                  <Loader2 className="w-7 h-7 text-white animate-spin" />
                ) : (
                  <CheckCircle2 className="w-7 h-7 text-white" />
                )}
              </div>
              <h2 className="text-xl font-bold tracking-tight">
                {paymentSuccess.nxtActivated
                  ? "TV Recharged & Active!"
                  : paymentSuccess.nxtQueued
                    ? "Processing TV Activation..."
                    : "Payment Successful!"}
              </h2>
              <p className="text-xs text-white/95 font-medium">
                {paymentSuccess.nxtActivated
                  ? `Set-Top Box activated${paymentSuccess.validity ? ` until ${paymentSuccess.validity}` : ""}`
                  : paymentSuccess.nxtQueued
                    ? "దయచేసి రీచార్జ్ పూర్తయ్యే వరకు మీ TV & Set-Top Box ను ON లోనే ఉంచండి."
                    : "చెల్లింపు పూర్తయింది • Balance updated instantly"}
              </p>
            </div>

            <div className="p-6 space-y-4">
              {paymentSuccess.nxtMessage && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold border ${paymentSuccess.nxtActivated
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                    }`}
                >
                  {paymentSuccess.nxtMessage}
                </div>
              )}

              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-3 text-sm">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-slate-500">Customer</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {customer.name} (#{customer.customerId})
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">
                    {paymentSuccess.platformFee && paymentSuccess.platformFee > 0
                      ? "Bill / Pack Credited"
                      : "Amount Paid"}
                  </span>
                  <span className="text-base font-bold text-emerald-600 tabular-nums">
                    ₹{paymentSuccess.amountPaid.toLocaleString("en-IN")}
                  </span>
                </div>
                {paymentSuccess.platformFee && paymentSuccess.platformFee > 0 ? (
                  <>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-500">Platform Fee</span>
                      <span className="font-semibold text-slate-700 tabular-nums">
                        ₹{paymentSuccess.platformFee.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-500">Total Paid</span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        ₹{(paymentSuccess.grossAmount ?? paymentSuccess.amountPaid).toLocaleString("en-IN")}
                      </span>
                    </div>
                  </>
                ) : null}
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
                  Back to Home
                </button>
              </div>
            </div>
          </div>
          <PolicyFooter businessName={businessName} helpline={helpline} />
        </div>
      </div>
    );
  }

  const now = new Date();
  const isBoxActive = customer.expiryDate ? customer.expiryDate >= now : false;
  const daysToExpiry = customer.expiryDate
    ? Math.ceil((customer.expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
    : null;
  const isExpiringSoon = isBoxActive && daysToExpiry !== null && daysToExpiry <= 5;
  const expiryLabel = customer.expiryDate
    ? customer.expiryDate.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    })
    : "—";

  return (
    <div className="min-h-screen bg-gradient-to-b from-orange-50/70 via-slate-50 to-white px-3 sm:px-6 pt-4 sm:pt-6 pb-10 antialiased">
      <div className="max-w-[460px] w-full mx-auto space-y-3.5">
        <CustomerPromoBanner mode="ticker" />

        <CustomerPromoBanner mode="carousel" position="top" />

        {/* PWA Install App Banner (shown whenever not already installed) */}
        {!isStandalone && !installDismissed && (
          <div className="bg-slate-900 text-white rounded-2xl px-4 py-2.5 flex items-center justify-between gap-2.5 shadow-md">
            <div className="text-xs min-w-0">
              <p className="font-bold truncate">Install {businessName} App</p>
              <p className="text-[11px] text-slate-300 truncate">
                {installPrompt ? "1-tap install • Fast recharge" : "Save on Home Screen for 1-tap pay"}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleInstallPwa}
                className="inline-flex items-center gap-1.5 bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Install
              </button>
              <button
                type="button"
                onClick={() => setInstallDismissed(true)}
                aria-label="Dismiss install banner"
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Fallback 2-Step Install Guide Modal (for WhatsApp in-app browser / iPhone / non-prompt browsers) */}
        {showInstallGuide && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
            <div className="bg-white w-full max-w-sm rounded-2xl p-5 shadow-2xl border border-slate-200 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Install {businessName} App</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    ఫోన్ హోమ్ స్క్రీన్‌లో సేవ్ చేసుకోండి (2 స్టెప్పులు)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInstallGuide(false)}
                  className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {deviceInfo.isIos ? (
                <ol className="space-y-2.5 text-xs text-slate-700 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                  <li>
                    <strong>1.</strong> కింద Safari లో ఉన్న <strong>Share (⬆️)</strong> బటన్ నొక్కండి.
                  </li>
                  <li>
                    <strong>2.</strong> <strong>&ldquo;Add to Home Screen&rdquo;</strong> సెలెక్ట్ చేసి <strong>Add</strong> నొక్కండి.
                  </li>
                </ol>
              ) : deviceInfo.isInApp ? (
                <ol className="space-y-2.5 text-xs text-slate-700 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                  <li>
                    <strong>1.</strong> పైన కుడివైపున ఉన్న <strong>(⋮) మెనూ</strong> నొక్కి <strong>&ldquo;Open in Chrome&rdquo;</strong> క్లిక్ చేయండి.
                  </li>
                  <li>
                    <strong>2.</strong> Chrome లో పైన వచ్చే <strong>Install</strong> బటన్ నొక్కండి.
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2.5 text-xs text-slate-700 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                  <li>
                    <strong>1.</strong> బ్రౌజర్ పైన కుడివైపున ఉన్న <strong>(⋮) మెనూ</strong> నొక్కండి.
                  </li>
                  <li>
                    <strong>2.</strong> <strong>&ldquo;Install app&rdquo;</strong> లేదా <strong>&ldquo;Add to Home screen&rdquo;</strong> నొక్కండి.
                  </li>
                </ol>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleCopyInstallUrl}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold py-2.5 px-3 rounded-xl cursor-pointer"
                >
                  {copiedInstallUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedInstallUrl ? "Copied!" : "Copy Link"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowInstallGuide(false)}
                  className="flex-1 bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold py-2.5 px-3 rounded-xl cursor-pointer"
                >
                  Got it
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Top Brand Header */}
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
              <p className="text-[11px] text-slate-500 truncate">Customer Self-Service App</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={`tel:+91${helpline}`}
              className="inline-flex items-center gap-1 bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 text-xs font-semibold px-2.5 py-1.5 rounded-full transition"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Help</span>
            </a>
            <button
              type="button"
              onClick={handleSwitchAccount}
              title="Switch Customer"
              className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Main Card */}
        <main className="bg-white rounded-2xl shadow-[0_10px_35px_rgba(15,23,42,0.08)] border border-slate-200/90 overflow-hidden">
          {/* Dark Navy Customer Banner */}
          <div className="bg-slate-900 text-white px-5 py-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${isBoxActive
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                        : "bg-rose-500/20 text-rose-300 border border-rose-400/30"
                      }`}
                  >
                    {isBoxActive ? "ACTIVE" : "EXPIRED"}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold tracking-tight border ${!isBoxActive
                        ? "bg-rose-500/25 text-rose-200 border-rose-400/50"
                        : isExpiringSoon
                          ? "bg-orange-500/30 text-orange-200 border-orange-400/60"
                          : "bg-amber-400/20 text-amber-200 border-amber-300/45"
                      }`}
                  >
                    <Calendar className="w-3 h-3 shrink-0" />
                    Exp: {expiryLabel}
                  </span>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-white truncate mt-1">
                  {customer.name}
                </h2>
                <p className="text-xs text-slate-300 font-mono truncate">
                  ID: {customer.customerId}
                  {customer.stbId ? ` • STB: ${customer.stbId}` : ""}
                </p>
              </div>

              <div className="text-right shrink-0 bg-white/10 px-3.5 py-2 rounded-xl border border-white/15">
                <p className="text-[10px] font-medium text-slate-300">Pending Due (బాకీ)</p>
                <p
                  className={`text-lg sm:text-xl font-extrabold tabular-nums mt-0.5 ${customer.balanceAmount > 0 ? "text-orange-400" : "text-emerald-400"
                    }`}
                >
                  ₹{customer.balanceAmount.toLocaleString("en-IN")}
                </p>
              </div>
            </div>

            {/* 2-Tab Navigation */}
            <div className="grid grid-cols-2 gap-1.5 bg-white/10 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setActiveTab("pay")}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${activeTab === "pay" ? "bg-orange-500 text-white shadow" : "text-slate-300"
                  }`}
              >
                <Zap className="w-3.5 h-3.5" />
                Recharge &amp; Pay
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("support")}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${activeTab === "support" ? "bg-orange-500 text-white shadow" : "text-slate-300"
                  }`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh &amp; Help
              </button>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            {activeTab === "support" ? (
              <CustomerSupportTab
                customerDocId={customer.id}
                actionToken={customerToken}
                hasStb={Boolean(customer.stbId)}
              />
            ) : (
              <>
                {nxtPackages.length > 0 && customer.stbId && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPayMode("recharge")}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition cursor-pointer ${payMode === "recharge"
                          ? "bg-orange-50 border-orange-500 text-orange-700"
                          : "bg-slate-50 border-slate-200 text-slate-600"
                        }`}
                    >
                      {nxtRenewal.action === "RENEWAL" ? "Renew TV" : "Self-Recharge TV"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayMode("due_only")}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition cursor-pointer ${payMode === "due_only"
                          ? "bg-orange-50 border-orange-500 text-orange-700"
                          : "bg-slate-50 border-slate-200 text-slate-600"
                        }`}
                    >
                      Pay Old Due Only
                    </button>
                  </div>
                )}

                {payMode === "recharge" && nxtPackages.length > 0 ? (
                  nxtRenewal.action === "LOCKED" ? (
                    <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 space-y-2 text-xs text-amber-950">
                      <p className="font-bold text-sm text-amber-900">
                        TV Connection Active — Renewal Locked
                      </p>
                      <p>
                        Your TV pack was recently recharged. NXT allows Renewal after 15 days
                        (<strong>{nxtRenewal.daysRemaining} day(s)</strong> left).
                      </p>
                      <p className="text-[11px] text-amber-800">
                        మీ టీవీ కనెక్షన్ యాక్టివ్‌లో ఉంది. {nxtRenewal.daysRemaining} రోజుల తర్వాత మళ్లీ Renewal చేసుకోవచ్చు. పాత బాకీ ఉంటే &ldquo;Pay Old Due Only&rdquo; ద్వారా పే చేయండి.
                      </p>
                    </div>
                  ) : (
                  <div className="space-y-3">
                    {nxtRenewal.action === "RENEWAL" &&
                    customer.packageName &&
                    nxtPackages.some(
                      (p) => p.name.toLowerCase() === customer.packageName.toLowerCase()
                    ) ? (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                            Renewing Current Pack
                          </div>
                          <div className="text-sm font-bold text-slate-900 mt-0.5">
                            {nxtPackages.find(
                              (p) => p.name.toLowerCase() === customer.packageName.toLowerCase()
                            )?.name}
                          </div>
                        </div>
                        <span className="font-black text-base text-slate-900 shrink-0">
                          ₹{nxtPackages.find(
                            (p) => p.name.toLowerCase() === customer.packageName.toLowerCase()
                          )?.price}
                        </span>
                      </div>
                    ) : (
                    <>
                    <label className="text-xs font-semibold text-slate-700 block">
                      Select TV Pack (ప్యాక్ ఎంచుకోండి)
                    </label>
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {nxtPackages.map((pkg) => {
                        const isSelected = pkg.id === selectedPkgId;
                        const isCurrent =
                          customer.packageName &&
                          pkg.name.toLowerCase() === customer.packageName.toLowerCase();
                        return (
                          <button
                            key={pkg.id}
                            type="button"
                            onClick={() => setSelectedPkgId(pkg.id)}
                            className={`w-full text-left p-3 rounded-xl border-2 flex items-center justify-between gap-2 transition cursor-pointer ${isSelected
                                ? "border-orange-500 bg-orange-50/50"
                                : "border-slate-200 hover:border-orange-200"
                              }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-sm text-slate-900">{pkg.name}</span>
                                {isCurrent && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                                    Current
                                  </span>
                                )}
                                {pkg.isHd && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-700">
                                    HD Box Only
                                  </span>
                                )}
                              </div>
                              {pkg.description && (
                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                  {pkg.description}
                                </p>
                              )}
                            </div>
                            <span className="font-black text-base text-slate-900 shrink-0">
                              ₹{pkg.price}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    </>
                    )}

                    {rechargeQuote && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5 text-xs">
                        <div className="flex justify-between text-slate-600">
                          <span>Selected Pack</span>
                          <span className="font-bold">₹{rechargeQuote.packagePrice}</span>
                        </div>
                        {rechargeQuote.pendingDue > 0 && (
                          <div className="flex justify-between text-amber-700 font-semibold">
                            <span>Old Pending Due (₹0 Rule)</span>
                            <span>+ ₹{rechargeQuote.pendingDue}</span>
                          </div>
                        )}
                        {rechargeQuote.advanceCredit > 0 && (
                          <div className="flex justify-between text-emerald-700 font-semibold">
                            <span>Advance Credit Applied</span>
                            <span>- ₹{rechargeQuote.advanceCredit}</span>
                          </div>
                        )}
                        {platformFeeAmount > 0 && (
                          <div className="flex justify-between text-slate-600">
                            <span>
                              Platform Fee{" "}
                              <span className="text-[10px] text-slate-400">
                                (Online payment)
                              </span>
                            </span>
                            <span className="font-semibold tabular-nums">
                              + ₹{platformFeeAmount.toLocaleString("en-IN")}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-black text-slate-900">
                          <span>Total Payable (చెల్లించాల్సింది)</span>
                          <span className="text-orange-600 tabular-nums">
                            ₹{(totalPayableWithFee ?? rechargeQuote.payableAmount).toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                  )
                ) : (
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
                      <span className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-2xl font-bold text-orange-500">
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
                        className={`flex items-center gap-2 text-xs font-medium px-3 py-2 rounded-lg border ${remainingDue === 0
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
                    {validAmount !== null && platformFeeAmount > 0 && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1 text-xs">
                        <div className="flex justify-between text-slate-600">
                          <span>Bill Amount</span>
                          <span className="font-semibold tabular-nums">
                            ₹{validAmount.toLocaleString("en-IN")}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>
                            Platform Fee{" "}
                            <span className="text-[10px] text-slate-400">
                              (Online payment)
                            </span>
                          </span>
                          <span className="font-semibold tabular-nums">
                            + ₹{platformFeeAmount.toLocaleString("en-IN")}
                          </span>
                        </div>
                        <div className="flex justify-between pt-1.5 border-t border-slate-200 text-sm font-black text-slate-900">
                          <span>Total Payable (చెల్లించాల్సింది)</span>
                          <span className="text-orange-600 tabular-nums">
                            ₹{(totalPayableWithFee ?? validAmount).toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {payMode === "recharge" && nxtPackages.length > 0 && nxtRenewal.action !== "LOCKED" && (
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border-2 border-amber-200 bg-amber-50/70 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={tvConfirmedOn}
                      onChange={(e) => setTvConfirmedOn(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-amber-400 text-orange-600 focus:ring-orange-500 cursor-pointer shrink-0"
                    />
                    <span className="text-xs leading-snug text-amber-950">
                      <strong className="block font-bold">
                        My TV &amp; Set-Top Box are switched ON right now
                      </strong>
                      <span className="text-[11px] text-amber-900">
                        టీవీ మరియు సెట్-టాప్ బాక్స్ ఆన్‌లో ఉన్నాయి. రీచార్జ్ పూర్తయ్యే వరకు ఆన్‌లోనే ఉంచండి.
                      </span>
                    </span>
                  </label>
                )}

                {payError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{payError}</span>
                  </div>
                )}

                {!(payMode === "recharge" && nxtPackages.length > 0 && nxtRenewal.action === "LOCKED") && (
                <button
                  type="button"
                  disabled={
                    !validAmount ||
                    isProcessing ||
                    (payMode === "recharge" && nxtPackages.length > 0 && !tvConfirmedOn)
                  }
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
                        {payMode === "recharge"
                          ? `Pay ₹${totalPayableWithFee ? totalPayableWithFee.toLocaleString("en-IN") : 0} & ${nxtRenewal.action === "RENEWAL" ? "Renew TV" : "Activate TV"}`
                          : `Pay ₹${totalPayableWithFee ? totalPayableWithFee.toLocaleString("en-IN") : 0} Now`}
                      </span>
                      <ArrowRight className="w-4 h-4 opacity-90" />
                    </>
                  )}
                </button>
                )}
              </>
            )}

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
                href={`/passbook?id=${encodeURIComponent(customer.id)}${customerToken ? `&token=${encodeURIComponent(customerToken)}` : ""}`}
                className="text-orange-600 hover:text-orange-700 font-semibold inline-flex items-center gap-1 transition"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Passbook (పాస్‌బుక్)</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </main>

        <CustomerPromoBanner mode="carousel" position="bottom" />

        <div className="space-y-1.5 text-center pt-1">
          <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 font-medium">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>100% Secure Payment • Instant Balance &amp; TV Update</span>
          </p>
          <PolicyFooter businessName={businessName} helpline={helpline} />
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
