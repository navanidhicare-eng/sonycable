"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Building, CheckCircle2, Loader2, PhoneCall, RefreshCw, ShieldAlert, XCircle } from "lucide-react";

interface BankChangeRequestItem {
  requestId: string;
  adminId: string;
  businessName: string;
  cashfreeVendorId: string;
  originalEmail: string;
  originalPhone: string;
  oldBankMasked: string;
  oldIfsc: string;
  maskedBankAccount: string;
  newIfsc: string;
  newAccountHolder: string;
  reason: string;
  status: string;
  rejectionReason: string | null;
  createdAt: string | null;
}

export default function SuperAdminBankApprovals() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<BankChangeRequestItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/approve-bank-change", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load bank requests");
      setRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Bank Approvals Error",
        description: err?.message || "Could not load bank change requests.",
      });
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  async function handleDecision(item: BankChangeRequestItem, decision: "approve" | "reject") {
    if (!user) return;
    setBusyId(item.requestId);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/approve-bank-change", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          requestId: item.requestId,
          decision,
          rejectionReason: decision === "reject" ? "Rejected during Super-Admin review" : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Action failed");

      toast({
        title: decision === "approve" ? "Bank Change Approved" : "Bank Change Rejected",
        description:
          decision === "approve"
            ? `${item.businessName} updated via Cashfree (KYC status: ${data.vendorKycStatus}).`
            : `Request for ${item.businessName} rejected.`,
      });
      await loadRequests();
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Decision Failed",
        description: err?.message || "Could not complete request.",
      });
    } finally {
      setBusyId(null);
    }
  }

  const pendingApprovals = requests.filter((r) => r.status === "PENDING_ADMIN_APPROVAL");
  const otherRecent = requests.filter((r) => r.status !== "PENDING_ADMIN_APPROVAL").slice(0, 5);

  if (!loading && requests.length === 0) {
    return null;
  }

  return (
    <Card className="border-amber-200/90 bg-amber-50/30">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-bold text-[#0F2A44] flex items-center justify-between gap-2 flex-wrap">
          <span className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            <span>Locked Bank Account Change Requests</span>
            {pendingApprovals.length > 0 && (
              <Badge className="bg-amber-600 text-white text-[10px]">
                {pendingApprovals.length} Pending Approval
              </Badge>
            )}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={loadRequests} disabled={loading}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
            Refresh
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <div className="py-3 flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Checking bank change requests...</span>
          </div>
        ) : pendingApprovals.length === 0 ? (
          <p className="text-xs text-slate-500">No bank change requests awaiting approval right now.</p>
        ) : (
          pendingApprovals.map((item) => {
            const isBusy = busyId === item.requestId;
            return (
              <div
                key={item.requestId}
                className="p-3.5 rounded-xl bg-white border border-amber-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-[#0F2A44] flex items-center gap-1">
                      <Building className="h-3.5 w-3.5 text-amber-600" />
                      {item.businessName}
                    </span>
                    <Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-200 text-[10px]">
                      OTP Verified
                    </Badge>
                  </div>
                  <p className="text-slate-700">
                    Old: <strong>{item.oldBankMasked || "—"}</strong> ({item.oldIfsc || "—"}) → New:{" "}
                    <strong className="text-emerald-700">{item.maskedBankAccount}</strong> (
                    <strong>{item.newIfsc}</strong> • {item.newAccountHolder})
                  </p>
                  <p className="text-[11px] text-slate-500 flex items-center gap-3 flex-wrap">
                    <span className="inline-flex items-center gap-1">
                      <PhoneCall className="h-3 w-3 text-emerald-600" />
                      Verify Phone: <strong>{item.originalPhone || "—"}</strong>
                    </span>
                    <span>Email: {item.originalEmail}</span>
                    {item.reason ? <span>Note: {item.reason}</span> : null}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => handleDecision(item, "approve")}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs"
                  >
                    {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1" />}
                    Approve &amp; Sync Cashfree
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={isBusy}
                    onClick={() => handleDecision(item, "reject")}
                    className="text-xs"
                  >
                    <XCircle className="h-3.5 w-3.5 mr-1" />
                    Reject
                  </Button>
                </div>
              </div>
            );
          })
        )}

        {otherRecent.length > 0 && (
          <div className="pt-2 border-t border-amber-200/60 space-y-1">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">Recent History</div>
            {otherRecent.map((r) => (
              <div key={r.requestId} className="text-xs text-slate-600 flex items-center justify-between gap-2">
                <span>
                  <strong>{r.businessName}</strong> → {r.maskedBankAccount} ({r.newIfsc})
                </span>
                <Badge variant="outline" className="text-[10px] uppercase">
                  {r.status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
