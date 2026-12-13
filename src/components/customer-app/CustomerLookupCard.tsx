"use client";

import React, { useState } from "react";
import { Loader2, Search, Tv, ShieldCheck } from "lucide-react";

interface CustomerLookupCardProps {
  onSuccess: (customerDocId: string, accessToken?: string) => void;
}

export function CustomerLookupCard({ onSuccess }: CustomerLookupCardProps) {
  const [customerId, setCustomerId] = useState("");
  const [mobile, setMobile] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!customerId.trim() || mobile.replace(/\D/g, "").length < 4) {
      setError("Enter your Customer ID and registered Mobile number (or last 4 digits).");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/customer/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: customerId.trim(),
          mobile: mobile.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.customerDocId) {
        setError(data?.error || "Account not found.");
        return;
      }
      onSuccess(data.customerDocId, data.accessToken);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-orange-50/70 via-slate-50 to-white px-4 pt-10 pb-10">
      <div className="max-w-md w-full mx-auto bg-white rounded-2xl shadow-lg border border-orange-100 overflow-hidden">
        <div className="bg-slate-900 text-white px-6 py-5 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-orange-500 flex items-center justify-center shrink-0">
            <Tv className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold flex items-center gap-1.5">
              Cable TV Customer App
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </h1>
            <p className="text-xs text-slate-300">
              Recharge • Check Due • Refresh Box • Passbook
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700">
              Customer ID (కస్టమర్ ఐడి)
            </label>
            <input
              type="text"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              placeholder="e.g. 69, 1055"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700">
              Registered Mobile Number (మొబైల్ నంబర్)
            </label>
            <input
              type="tel"
              inputMode="numeric"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="10-digit mobile or last 4 digits"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
            />
          </div>

          {error && (
            <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-orange-500 hover:bg-orange-600 disabled:bg-slate-300 text-white font-bold text-sm py-3.5 rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            <span>Open My Account</span>
          </button>
        </form>
      </div>
    </div>
  );
}
