"use client";

import React, { useState } from "react";
import { RefreshCw, MessageSquareWarning, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";

interface CustomerSupportTabProps {
  customerDocId: string;
  actionToken?: string;
  hasStb: boolean;
}

const ISSUES = ["No Signal", "Wire Cut", "Box Issue", "Billing", "Other"];

export function CustomerSupportTab({ customerDocId, actionToken, hasStb }: CustomerSupportTabProps) {
  const [retrackBusy, setRetrackBusy] = useState(false);
  const [retrackMsg, setRetrackMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [issue, setIssue] = useState("No Signal");
  const [notes, setNotes] = useState("");
  const [compBusy, setCompBusy] = useState(false);
  const [compMsg, setCompMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function handleRetrack() {
    setRetrackBusy(true);
    setRetrackMsg(null);
    try {
      const res = await fetch("/api/customer/retrack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerDocId, actionToken }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setRetrackMsg({ ok: false, text: data?.error || "Unable to refresh box right now." });
      } else {
        setRetrackMsg({ ok: true, text: data.message });
      }
    } catch {
      setRetrackMsg({ ok: false, text: "Network error. Please try again." });
    } finally {
      setRetrackBusy(false);
    }
  }

  async function handleComplaint(e: React.FormEvent) {
    e.preventDefault();
    setCompBusy(true);
    setCompMsg(null);
    try {
      const res = await fetch("/api/customer/complaint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerDocId, actionToken, issue, notes }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setCompMsg({ ok: false, text: data?.error || "Could not submit complaint." });
      } else {
        setNotes("");
        setCompMsg({
          ok: true,
          text: "Complaint submitted! Our technician will check shortly.",
        });
      }
    } catch {
      setCompMsg({ ok: false, text: "Network error. Please try again." });
    } finally {
      setCompBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {hasStb && (
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-4 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              No Signal? Refresh Your Box (బాక్స్ రీఫ్రెష్)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Keep your TV &amp; Set-Top Box ON, then tap below to refresh signal (max 3/day).
            </p>
          </div>

          <button
            type="button"
            disabled={retrackBusy}
            onClick={handleRetrack}
            className="w-full bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 text-white font-bold text-xs sm:text-sm py-3 rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
          >
            {retrackBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>{retrackBusy ? "Refreshing Signal..." : "Refresh Set-Top Box Signal"}</span>
          </button>

          {retrackMsg && (
            <div
              className={`flex items-start gap-2 text-xs font-medium px-3 py-2 rounded-lg border ${
                retrackMsg.ok
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-red-50 text-red-700 border-red-200"
              }`}
            >
              {retrackMsg.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{retrackMsg.text}</span>
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleComplaint} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <MessageSquareWarning className="w-4 h-4 text-orange-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Raise a Complaint (ఫిర్యాదు చేయండి)
          </h3>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ISSUES.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setIssue(item)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                issue === item
                  ? "bg-orange-500 text-white border-orange-500"
                  : "bg-white text-slate-700 border-slate-200 hover:border-orange-300"
              }`}
            >
              {item}
            </button>
          ))}
        </div>

        <textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional details (e.g. wire loose near pole)..."
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
        />

        {compMsg && (
          <div
            className={`text-xs font-medium px-3 py-2 rounded-lg border ${
              compMsg.ok
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-red-50 text-red-700 border-red-200"
            }`}
          >
            {compMsg.text}
          </div>
        )}

        <button
          type="submit"
          disabled={compBusy}
          className="w-full bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-bold text-xs sm:text-sm py-2.5 rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
        >
          {compBusy && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>{compBusy ? "Submitting..." : "Submit Complaint"}</span>
        </button>
      </form>
    </div>
  );
}
