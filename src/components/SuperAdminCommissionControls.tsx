"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { History, Loader2, Percent, IndianRupee, ShieldCheck } from "lucide-react";

interface AuditEntry {
  id: string;
  scope: string;
  targetAdminId: string | null;
  targetBusinessName: string | null;
  previousRule: { feeType: string; feeValue: number; passPgFeesToVendor: boolean } | null;
  newRule: { feeType: string; feeValue: number; passPgFeesToVendor: boolean } | null;
  createdAt: string | null;
}

export default function SuperAdminCommissionControls({
  onGlobalConfigLoaded,
}: {
  onGlobalConfigLoaded?: (cfg: { feeType: "PERCENTAGE" | "FLAT"; feeValue: number } | null) => void;
}) {
  const { user } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [feeType, setFeeType] = useState<"PERCENTAGE" | "FLAT">("PERCENTAGE");
  const [feeValue, setFeeValue] = useState("2");
  const [passPgFeesToVendor, setPassPgFeesToVendor] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [showAudit, setShowAudit] = useState(false);

  const loadConfig = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/commission", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load commission config");

      if (data.globalConfig) {
        const gt = data.globalConfig.feeType === "FLAT" ? "FLAT" : "PERCENTAGE";
        const gv = Number(data.globalConfig.feeValue ?? 0);
        setConfigured(true);
        setFeeType(gt);
        setFeeValue(String(gv));
        setPassPgFeesToVendor(Boolean(data.globalConfig.passPgFeesToVendor));
        onGlobalConfigLoaded?.({ feeType: gt, feeValue: gv });
      } else {
        setConfigured(false);
        onGlobalConfigLoaded?.(null);
      }

      if (Array.isArray(data.auditLogs)) {
        setAuditLogs(data.auditLogs);
      }
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Commission Load Error",
        description: err?.message || "Could not load commission settings.",
      });
    } finally {
      setLoading(false);
    }
  }, [user, toast, onGlobalConfigLoaded]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  async function handleSaveGlobal() {
    if (!user) return;
    const numericVal = Number(feeValue);
    if (!Number.isFinite(numericVal) || numericVal < 0) {
      toast({ variant: "destructive", title: "Invalid Rate", description: "Fee must be 0 or higher." });
      return;
    }
    if (feeType === "PERCENTAGE" && numericVal > 100) {
      toast({ variant: "destructive", title: "Invalid Rate", description: "Percentage cannot exceed 100%." });
      return;
    }

    setSaving(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/commission", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          scope: "global",
          feeType,
          feeValue: numericVal,
          passPgFeesToVendor,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Save failed");

      toast({
        title: "Global Commission Saved",
        description:
          feeType === "PERCENTAGE"
            ? `Default platform fee updated to ${numericVal}% per online bill.`
            : `Default platform fee updated to ₹${numericVal} flat per online bill.`,
      });
      await loadConfig();
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Save Failed",
        description: err?.message || "Could not save commission config.",
      });
    } finally {
      setSaving(false);
    }
  }

  const sampleBill = 300;
  const parsedVal = Number(feeValue);
  const sampleCommission =
    Number.isFinite(parsedVal) && parsedVal >= 0
      ? Math.round((feeType === "PERCENTAGE" ? (sampleBill * parsedVal) / 100 : parsedVal) * 100) / 100
      : 0;
  const sampleOperatorShare = Math.max(0, Math.round((sampleBill - sampleCommission) * 100) / 100);

  return (
    <Card className="border-emerald-200/80 bg-emerald-50/30">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-bold text-[#0F2A44] flex items-center justify-between gap-2 flex-wrap">
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>Easy Split Platform Commission (Global Default)</span>
            <Badge
              variant="outline"
              className={
                configured
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                  : "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
              }
            >
              {configured ? "Active" : "Not Configured Yet"}
            </Badge>
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowAudit((v) => !v)}
              className="text-xs"
            >
              <History className="h-3.5 w-3.5 mr-1" />
              {showAudit ? "Hide Audit" : `Audit (${auditLogs.length})`}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={loading || saving}
              onClick={handleSaveGlobal}
              className="bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
              Save Commission Rule
            </Button>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <div className="py-4 flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading platform commission configuration...</span>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Fee Type</label>
                <div className="grid grid-cols-2 gap-1.5 mt-1">
                  <button
                    type="button"
                    onClick={() => setFeeType("PERCENTAGE")}
                    className={`h-9 rounded-md border text-xs font-bold flex items-center justify-center gap-1 cursor-pointer transition ${
                      feeType === "PERCENTAGE"
                        ? "bg-[#0F2A44] text-white border-[#0F2A44]"
                        : "bg-white text-slate-700 border-slate-200"
                    }`}
                  >
                    <Percent className="h-3.5 w-3.5" />
                    Percent
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeeType("FLAT")}
                    className={`h-9 rounded-md border text-xs font-bold flex items-center justify-center gap-1 cursor-pointer transition ${
                      feeType === "FLAT"
                        ? "bg-[#0F2A44] text-white border-[#0F2A44]"
                        : "bg-white text-slate-700 border-slate-200"
                    }`}
                  >
                    <IndianRupee className="h-3.5 w-3.5" />
                    Flat ₹
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-600">
                  {feeType === "PERCENTAGE" ? "Commission (%)" : "Flat Fee (₹ / Txn)"}
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={feeValue}
                  onChange={(e) => setFeeValue(e.target.value)}
                  className="mt-1 bg-white"
                />
              </div>

              <div>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 h-9 px-3 bg-white border border-slate-200 rounded-md cursor-pointer">
                  <input
                    type="checkbox"
                    checked={passPgFeesToVendor}
                    onChange={(e) => setPassPgFeesToVendor(e.target.checked)}
                    className="accent-emerald-700"
                  />
                  <span>Pass PG fees to vendor</span>
                </label>
              </div>

              <div className="h-9 px-3 bg-white border border-emerald-200 rounded-md flex items-center justify-between text-xs">
                <span className="text-slate-500">On ₹{sampleBill} bill:</span>
                <span className="font-bold text-[#0F2A44]">
                  Fee ₹{sampleCommission} → Op ₹{sampleOperatorShare}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-slate-500">
              Applies to all operators without a custom override. Rate changes only affect new orders created afterward.
            </p>

            {showAudit && (
              <div className="border border-slate-200 bg-white rounded-xl overflow-hidden divide-y divide-slate-100 max-h-52 overflow-y-auto">
                {auditLogs.length === 0 ? (
                  <div className="p-3 text-xs text-slate-500 text-center">No commission changes logged yet.</div>
                ) : (
                  auditLogs.map((a) => (
                    <div key={a.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-slate-800">{a.targetBusinessName || a.scope}</span>{" "}
                        <span className="text-slate-500">
                          {a.newRule
                            ? `→ ${a.newRule.feeType === "PERCENTAGE" ? `${a.newRule.feeValue}%` : `₹${a.newRule.feeValue} flat`}`
                            : "→ Reset to Global Default"}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {a.createdAt ? new Date(a.createdAt).toLocaleString("en-IN") : "—"}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
