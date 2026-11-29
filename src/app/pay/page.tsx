"use client";

import React, { Suspense, useEffect, useState, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { db } from "@/lib/firebase";
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import QRCode from "qrcode";
import {
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  ExternalLink,
  MessageCircle,
  Smartphone,
  QrCode as QrIcon,
  HelpCircle,
  RefreshCw,
  Wallet,
  ArrowRight,
  Info
} from "lucide-react";

// Secure immutable merchant configuration
const MERCHANT_CONFIG = {
  vpa: "Q339453897@ybl",
  name: "SONY CABLE & DTH NETWORK",
  merchantCode: "MSL5UFCB6",
  helpline: "9010737882",
  minAmount: 1,
  maxAmount: 50000,
} as const;

interface CustomerRecord {
  id: string;
  name: string;
  customerId: string;
  mobile: string;
  balanceAmount: number;
  area?: string;
  stbId?: string;
  connectionType?: string;
}

function PayContent() {
  const searchParams = useSearchParams();
  const customerParam = searchParams.get("id")?.trim() || "";
  const initialAmtParam = searchParams.get("amt")?.trim() || "";

  const [loading, setLoading] = useState<boolean>(true);
  const [customer, setCustomer] = useState<CustomerRecord | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Amount State
  const [amountStr, setAmountStr] = useState<string>("");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copiedUpi, setCopiedUpi] = useState<boolean>(false);
  const [utrNumber, setUtrNumber] = useState<string>("");
  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);
  const [isCopiedLink, setIsCopiedLink] = useState<boolean>(false);

  // 1. Fetch Customer Record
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

        // Try direct document ID lookup first
        const docRef = doc(db, "customers", customerParam);
        const docSnap = await getDoc(docRef);

        if (docSnap.exists()) {
          const data = docSnap.data();
          const cust: CustomerRecord = {
            id: docSnap.id,
            name: data.name || "Customer",
            customerId: data.customerId || customerParam,
            mobile: data.mobile || "",
            balanceAmount: Number(data.balanceAmount ?? 0),
            area: data.area || "",
            stbId: data.stbId || "",
            connectionType: data.connectionType || "Cable TV",
          };
          setCustomer(cust);
          initializeAmount(cust, initialAmtParam);
          return;
        }

        // Fallback: search by customerId field or mobile
        const qByCustId = query(
          collection(db, "customers"),
          where("customerId", "==", customerParam)
        );
        const snapByCustId = await getDocs(qByCustId);
        if (!snapByCustId.empty) {
          const foundDoc = snapByCustId.docs[0];
          const data = foundDoc.data();
          const cust: CustomerRecord = {
            id: foundDoc.id,
            name: data.name || "Customer",
            customerId: data.customerId || customerParam,
            mobile: data.mobile || "",
            balanceAmount: Number(data.balanceAmount ?? 0),
            area: data.area || "",
            stbId: data.stbId || "",
            connectionType: data.connectionType || "Cable TV",
          };
          setCustomer(cust);
          initializeAmount(cust, initialAmtParam);
          return;
        }

        setFetchError("ఖాతా కనుగొనబడలేదు (Customer record not found). దయచేసి కేబుల్ ఆపరేటర్‌ను సంప్రదించండి.");
      } catch (err: any) {
        console.error("Error fetching customer:", err);
        setFetchError("సర్వర్ కనెక్షన్ సమస్య. దయచేసి కాసేపటి తర్వాత మళ్ళీ ప్రయత్నించండి.");
      } finally {
        setLoading(false);
      }
    }

    loadCustomer();
  }, [customerParam, initialAmtParam]);

  const initializeAmount = (cust: CustomerRecord, initialAmt: string) => {
    const parsedInitial = parseFloat(initialAmt);
    if (!isNaN(parsedInitial) && parsedInitial >= MERCHANT_CONFIG.minAmount && parsedInitial <= MERCHANT_CONFIG.maxAmount) {
      setAmountStr(parsedInitial.toFixed(0));
    } else if (cust.balanceAmount > 0) {
      setAmountStr(cust.balanceAmount.toFixed(0));
    } else {
      setAmountStr("300");
    }
  };

  // Validated Numeric Amount
  const validAmount = useMemo(() => {
    const num = parseFloat(amountStr);
    if (isNaN(num) || num < MERCHANT_CONFIG.minAmount) return null;
    if (num > MERCHANT_CONFIG.maxAmount) return MERCHANT_CONFIG.maxAmount;
    return Math.round(num * 100) / 100;
  }, [amountStr]);

  // UPI Deep Link Generation
  const upiUrl = useMemo(() => {
    if (!validAmount) return "";
    const cleanId = (customer?.customerId || "CUSTOMER").replace(/[^a-zA-Z0-9-]/g, "");
    const note = `SONY-${cleanId}`.substring(0, 30);
    const amountFormatted = validAmount.toFixed(2);

    return `upi://pay?pa=${MERCHANT_CONFIG.vpa}&pn=${encodeURIComponent(MERCHANT_CONFIG.name)}&am=${amountFormatted}&cu=INR&tn=${encodeURIComponent(note)}`;
  }, [validAmount, customer]);

  // Generate QR Code data URL dynamically
  useEffect(() => {
    if (!upiUrl) {
      setQrDataUrl("");
      return;
    }

    let isMounted = true;
    QRCode.toDataURL(upiUrl, {
      width: 320,
      margin: 1,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0F172A",
        light: "#FFFFFF",
      },
    })
      .then((url) => {
        if (isMounted) setQrDataUrl(url);
      })
      .catch((err) => {
        console.error("QR Code generation error:", err);
      });

    return () => {
      isMounted = false;
    };
  }, [upiUrl]);

  const copyUpiId = async () => {
    try {
      await navigator.clipboard.writeText(MERCHANT_CONFIG.vpa);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2500);
    } catch (_) {}
  };

  const copyPageLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setIsCopiedLink(true);
      setTimeout(() => setIsCopiedLink(false), 2500);
    } catch (_) {}
  };

  const notifyOnWhatsApp = () => {
    if (!customer) return;
    const amountText = validAmount ? `₹${validAmount}` : "బిల్లు";
    const utrText = utrNumber.trim() ? `• UTR / ట్రాన్సాక్షన్ నంబర్: ${utrNumber.trim()}` : "";
    const msg = `నమస్కారం సోనీ కేబుల్ & DTH నెట్‌వర్క్,
నేను బిల్లు చెల్లింపును విజయవంతంగా పూర్తి చేశాను:
• కస్టమర్ ID: ${customer.customerId}
• పేరు: ${customer.name}
• చెల్లించిన మొత్తం: ${amountText}
${utrText}

దయచేసి రసీదు అప్‌డేట్ చేయగలరు. ధన్యవాదాలు!`;

    const encoded = encodeURIComponent(msg);
    window.open(`https://wa.me/91${MERCHANT_CONFIG.helpline}?text=${encoded}`, "_blank");
  };

  // Remaining Balance Preview
  const remainingDue = useMemo(() => {
    if (!customer || !validAmount) return null;
    return customer.balanceAmount - validAmount;
  }, [customer, validAmount]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="w-12 h-12 border-4 border-orange-500 border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-slate-700 font-medium">సురక్షిత చెల్లింపు వివరాలు లోడ్ అవుతున్నాయి...</p>
        <p className="text-xs text-slate-400 mt-1">Loading secure payment portal...</p>
      </div>
    );
  }

  if (fetchError || !customer) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-red-100 p-6 text-center">
          <div className="w-14 h-14 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 mb-2">చెల్లింపు లింక్ లోపం</h2>
          <p className="text-slate-600 text-sm mb-6">{fetchError || "Customer record not found."}</p>
          <div className="bg-slate-50 rounded-xl p-4 mb-6 text-left border border-slate-200">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">హెల్ప్‌లైన్ మద్దతు (Support)</p>
            <p className="text-sm font-bold text-slate-800">సోనీ కేబుల్ & DTH నెట్‌వర్క్</p>
            <p className="text-sm text-slate-600">ఫోన్ / వాట్సాప్: +91 {MERCHANT_CONFIG.helpline}</p>
          </div>
          <a
            href={`https://wa.me/91${MERCHANT_CONFIG.helpline}?text=${encodeURIComponent("నమస్కారం, నాకు చెల్లింపు లింక్ పనిచేయడం లేదు. సహాయం చేయగలరు.")}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3 px-4 rounded-xl transition shadow-sm"
          >
            <MessageCircle className="w-5 h-5" />
            వాట్సాప్‌లో సంప్రదించండి
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-orange-50 via-slate-50 to-slate-100 py-6 px-4 sm:px-6">
      <div className="max-w-xl mx-auto space-y-5">
        
        {/* Brand Header */}
        <header className="bg-white rounded-2xl shadow-sm border border-orange-100 p-4 sm:p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white font-black text-xl flex items-center justify-center shadow-md shadow-orange-500/20">
              S
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-extrabold text-slate-900 text-base sm:text-lg leading-tight">
                  SONY CABLE & DTH
                </h1>
                <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              </div>
              <p className="text-xs text-slate-500 font-medium">
                PhonePe & UPI డైరెక్ట్ బిల్ పేమెంట్ పోర్టల్
              </p>
            </div>
          </div>
          <div className="flex flex-col items-end">
            <span className="inline-flex items-center gap-1 bg-purple-50 text-purple-700 text-[11px] font-bold px-2 py-0.5 rounded-full border border-purple-200">
              <span className="w-1.5 h-1.5 bg-purple-600 rounded-full animate-pulse" />
              PhonePe Verified
            </span>
            <span className="text-[10px] text-slate-400 mt-0.5 font-mono">
              ID: {MERCHANT_CONFIG.merchantCode}
            </span>
          </div>
        </header>

        {/* Customer Account Details Card */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-300 uppercase tracking-wider font-semibold">ఖాతాదారుని వివరాలు</p>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight mt-0.5">{customer.name}</h2>
              <div className="flex items-center gap-2 mt-1">
                <span className="bg-white/10 text-white font-mono text-xs px-2 py-0.5 rounded">
                  ID: {customer.customerId}
                </span>
                {customer.mobile && (
                  <span className="text-xs text-slate-300">
                    • {customer.mobile}
                  </span>
                )}
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-300 uppercase tracking-wider font-semibold">మొత్తం బకాయి</p>
              <p className={`text-2xl sm:text-3xl font-black mt-0.5 ${customer.balanceAmount > 0 ? "text-rose-400" : "text-emerald-400"}`}>
                ₹{customer.balanceAmount.toLocaleString("en-IN")}
              </p>
              <span className="text-[11px] text-slate-300">
                {customer.balanceAmount > 0 ? "Pending Due" : "All Cleared"}
              </span>
            </div>
          </div>

          {/* Amount Editor Section */}
          <div className="p-5 sm:p-6 bg-white space-y-4">
            <div className="flex items-center justify-between">
              <label htmlFor="amount-input" className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                <Wallet className="w-4 h-4 text-orange-600" />
                చెల్లించదలచిన మొత్తం (Payment Amount):
              </label>
              <span className="text-xs text-slate-500 font-medium">మీరు మార్చుకోవచ్చు (Editable)</span>
            </div>

            {/* Editable Amount Input Box */}
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-2xl font-black text-slate-500">
                ₹
              </div>
              <input
                id="amount-input"
                type="number"
                inputMode="decimal"
                min={MERCHANT_CONFIG.minAmount}
                max={MERCHANT_CONFIG.maxAmount}
                value={amountStr}
                onChange={(e) => {
                  const val = e.target.value.replace(/[^0-9.]/g, "");
                  setAmountStr(val);
                }}
                placeholder="Enter amount..."
                className="w-full pl-10 pr-24 py-3.5 text-2xl font-black text-slate-900 bg-slate-50 border-2 border-orange-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-orange-500/10 focus:border-orange-500 transition shadow-inner"
              />
              <div className="absolute inset-y-0 right-0 pr-3 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setAmountStr(customer.balanceAmount > 0 ? customer.balanceAmount.toFixed(0) : "300")}
                  className="text-xs bg-orange-100 hover:bg-orange-200 text-orange-800 font-bold px-2.5 py-1.5 rounded-lg transition"
                >
                  Full Due
                </button>
              </div>
            </div>

            {/* Quick Amount Suggestion Chips */}
            <div className="flex flex-wrap gap-2 pt-1">
              {[
                { label: "పూర్తి బాకీ", val: customer.balanceAmount > 0 ? customer.balanceAmount : null },
                { label: "₹500", val: 500 },
                { label: "₹300", val: 300 },
                { label: "₹200", val: 200 },
                { label: "₹100", val: 100 },
              ]
                .filter((chip) => chip.val !== null && chip.val > 0)
                .map((chip, idx) => {
                  const isSelected = validAmount === chip.val;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setAmountStr(chip.val!.toString())}
                      className={`text-xs font-bold px-3 py-1.5 rounded-lg border transition ${
                        isSelected
                          ? "bg-orange-600 text-white border-orange-600 shadow-sm"
                          : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
            </div>

            {/* Real-time Dynamic Due Calculation Banner */}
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
                      ? "పూర్తి బాకీ క్లియర్ అవుతుంది (Balance Cleared!)"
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
          </div>
        </div>

        {/* Dynamic QR Code & Direct Payment Options */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 sm:p-6 text-center space-y-5">
          <div>
            <div className="inline-flex items-center gap-1.5 bg-slate-100 text-slate-700 text-xs font-bold px-3 py-1 rounded-full mb-2">
              <QrIcon className="w-3.5 h-3.5 text-orange-600" />
              స్కాన్ లేదా డైరెక్ట్ యాప్‌తో చెల్లించండి
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
              Scan Dynamic QR / 1-Tap Pay
            </h3>
            <p className="text-xs text-slate-500">
              PhonePe, Google Pay, Paytm, Cred లేదా ఏదైనా UPI యాప్‌తో చెల్లించవచ్చు
            </p>
          </div>

          {/* Dynamic Generated QR Code */}
          <div className="relative inline-block mx-auto bg-white p-4 rounded-2xl border-2 border-slate-200 shadow-sm">
            {qrDataUrl ? (
              <div className="relative">
                <img
                  src={qrDataUrl}
                  alt={`UPI QR for ${validAmount ? `₹${validAmount}` : "payment"}`}
                  className="w-56 h-56 sm:w-64 sm:h-64 mx-auto rounded-lg object-contain"
                />
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-10 h-10 bg-white rounded-full p-1 shadow-md border border-slate-200 flex items-center justify-center font-bold text-orange-600 text-xs">
                    ₹{validAmount ? validAmount.toFixed(0) : "0"}
                  </div>
                </div>
              </div>
            ) : (
              <div className="w-56 h-56 flex flex-col items-center justify-center text-slate-400">
                <RefreshCw className="w-8 h-8 animate-spin mb-2" />
                <p className="text-xs">సరైన మొత్తాన్ని నమోదు చేయండి</p>
              </div>
            )}

            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between px-2 text-[11px] text-slate-500">
              <span className="font-medium">UPI VPA:</span>
              <div className="flex items-center gap-1">
                <span className="font-mono font-bold text-slate-800">{MERCHANT_CONFIG.vpa}</span>
                <button
                  type="button"
                  onClick={copyUpiId}
                  className="text-orange-600 hover:text-orange-700 p-1"
                  title="Copy UPI ID"
                >
                  {copiedUpi ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          {/* One-Tap Mobile Payment Launchers (Mobile / Tablet Users) */}
          {validAmount && upiUrl && (
            <div className="space-y-2.5 pt-2">
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                మొబైల్‌లో నేరుగా చెల్లించండి (One-Tap UPI Apps)
              </p>

              {/* Primary PhonePe Intent */}
              <a
                href={upiUrl}
                className="w-full flex items-center justify-center gap-2 bg-[#5f259f] hover:bg-[#4d1d82] text-white font-bold py-3.5 px-4 rounded-xl shadow-md transition transform active:scale-[0.98]"
              >
                <div className="w-6 h-6 rounded-full bg-white text-[#5f259f] flex items-center justify-center font-black text-xs">
                  पे
                </div>
                <span>Pay ₹{validAmount.toLocaleString("en-IN")} via PhonePe / UPI</span>
                <ArrowRight className="w-4 h-4 ml-1 opacity-70" />
              </a>

              {/* Alternative UPI Apps Row */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <a
                  href={`gpay://upi/pay?pa=${MERCHANT_CONFIG.vpa}&pn=${encodeURIComponent(MERCHANT_CONFIG.name)}&am=${validAmount.toFixed(2)}&cu=INR&tn=SONY-${customer.customerId}`}
                  onClick={(e) => {
                    // Fallback to standard UPI url if specific scheme fails
                    setTimeout(() => {
                      window.location.href = upiUrl;
                    }, 500);
                  }}
                  className="flex items-center justify-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold py-2.5 px-3 rounded-xl border border-slate-200 transition"
                >
                  <span className="font-bold text-blue-600">G</span>Pay
                </a>
                <a
                  href={`paytmmp://pay?pa=${MERCHANT_CONFIG.vpa}&pn=${encodeURIComponent(MERCHANT_CONFIG.name)}&am=${validAmount.toFixed(2)}&cu=INR&tn=SONY-${customer.customerId}`}
                  onClick={(e) => {
                    setTimeout(() => {
                      window.location.href = upiUrl;
                    }, 500);
                  }}
                  className="flex items-center justify-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold py-2.5 px-3 rounded-xl border border-slate-200 transition"
                >
                  <span className="font-bold text-sky-600">Paytm</span> / Other
                </a>
              </div>
            </div>
          )}

          {/* Post Payment Confirmation & WhatsApp Notification */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <button
              type="button"
              onClick={() => setShowConfirmModal(true)}
              className="w-full inline-flex items-center justify-center gap-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold py-3 px-4 rounded-xl transition text-sm"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              చెల్లింపు పూర్తయిందా? ఇక్కడ క్లిక్ చేయండి (I have Paid)
            </button>

            <div className="flex items-center justify-center gap-4 text-xs text-slate-500">
              <a
                href={`/passbook?id=${customer.id}`}
                className="hover:text-slate-800 underline inline-flex items-center gap-1"
              >
                పాస్‌బుక్ చూడండి (View Passbook)
                <ExternalLink className="w-3 h-3" />
              </a>
              <span>•</span>
              <button
                type="button"
                onClick={copyPageLink}
                className="hover:text-slate-800 inline-flex items-center gap-1"
              >
                {isCopiedLink ? "లింక్ కాపీ చేయబడింది!" : "పేజీ లింక్ కాపీ చేయండి"}
              </button>
            </div>
          </div>
        </div>

        {/* Confirmation Modal */}
        {showConfirmModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
              <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="text-center">
                <h4 className="text-lg font-bold text-slate-900">చెల్లింపు సమాచారం ధృవీకరణ</h4>
                <p className="text-xs text-slate-500 mt-1">
                  మీరు చెల్లించిన UTR / ట్రాన్సాక్షన్ నంబర్‌ను వాట్సాప్‌లో పంపడం ద్వారా మీ బ్యాలెన్స్ వెంటనే క్లియర్ చేయబడుతుంది.
                </p>
              </div>

              <div className="space-y-1.5 text-left">
                <label className="text-xs font-bold text-slate-700">
                  UPI Ref / UTR నంబర్ (Optional - 12 Digits):
                </label>
                <input
                  type="text"
                  maxLength={20}
                  value={utrNumber}
                  onChange={(e) => setUtrNumber(e.target.value.replace(/[^0-9a-zA-Z]/g, ""))}
                  placeholder="ఉదా: 432156789012"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-orange-500 font-mono"
                />
              </div>

              <div className="bg-slate-50 p-3 rounded-xl text-xs space-y-1 border border-slate-200 text-slate-600">
                <p>• కస్టమర్ ID: <strong className="text-slate-800">{customer.customerId}</strong></p>
                <p>• చెల్లించిన మొత్తం: <strong className="text-slate-800">₹{validAmount || 0}</strong></p>
                <p>• Payee VPA: <strong className="text-slate-800">{MERCHANT_CONFIG.vpa}</strong></p>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(false)}
                  className="flex-1 py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold rounded-xl transition"
                >
                  రద్దు చేయి (Cancel)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    notifyOnWhatsApp();
                    setShowConfirmModal(false);
                  }}
                  className="flex-1 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl transition inline-flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <MessageCircle className="w-4 h-4" />
                  వాట్సాప్‌లో పంపండి
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Security & Operator Disclaimer Footer */}
        <footer className="text-center text-xs text-slate-500 space-y-1.5 py-4">
          <div className="flex items-center justify-center gap-1.5 text-slate-600 font-semibold">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>100% సురక్షిత నేరుగా బ్యాంక్ బదిలీ (NPCI Unified Payments Interface)</span>
          </div>
          <p className="text-[11px] text-slate-400">
            మర్చంట్: SONY CABLE & DTH NETWORK • VPA: {MERCHANT_CONFIG.vpa} • హెల్ప్‌లైన్: {MERCHANT_CONFIG.helpline}
          </p>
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
          <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <PayContent />
    </Suspense>
  );
}
