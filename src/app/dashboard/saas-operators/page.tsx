"use client";

import React, { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import { useAuth } from "@/hooks/useAuth";
import {
  collection,
  doc,
  onSnapshot,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  Crown,
  Loader2,
  Phone,
  Search,
  ShieldAlert,
  Sparkles,
  UserCheck,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

interface TenantDoc {
  id: string;
  adminId: string;
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  helpline: string;
  plan: string;
  status: string;
  expiresAt: Date | null;
  createdAt: Date | null;
}

function parseTs(val: any): Date | null {
  if (!val) return null;
  if (typeof val?.toDate === "function") return val.toDate();
  if (val instanceof Date) return val;
  if (typeof val === "string") {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export default function SaasOperatorsPage() {
  const { userRole, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const [tenants, setTenants] = useState<TenantDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, "tenants"),
      (snap) => {
        const list: TenantDoc[] = snap.docs.map((d) => {
          const data = d.data();
          const validUntil = parseTs(data.validUntil);
          const trialEndsAt = parseTs(data.trialEndsAt);
          return {
            id: d.id,
            adminId: (data.adminId || d.id).toString(),
            businessName: (data.businessName || "Unnamed Network").toString(),
            ownerName: (data.ownerName || "Operator").toString(),
            ownerEmail: (data.ownerEmail || "").toString(),
            helpline: (data.helpline || data.mobile || "").toString(),
            plan: (data.plan || "trial").toString(),
            status: (data.status || "trial").toString(),
            expiresAt: validUntil || trialEndsAt,
            createdAt: parseTs(data.createdAt),
          };
        });
        list.sort((a, b) => {
          const ta = a.createdAt?.getTime() ?? 0;
          const tb = b.createdAt?.getTime() ?? 0;
          return tb - ta;
        });
        setTenants(list);
        setLoading(false);
      },
      (err) => {
        console.error("Failed to load tenants:", err);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const stats = useMemo(() => {
    const now = new Date();
    let active = 0;
    let trial = 0;
    let expiredOrSuspended = 0;

    for (const t of tenants) {
      const isExpired = t.expiresAt ? t.expiresAt < now : false;
      if (t.status === "suspended" || t.status === "expired" || isExpired) {
        expiredOrSuspended++;
      } else if (t.status === "active") {
        active++;
      } else {
        trial++;
      }
    }
    return { total: tenants.length, active, trial, expiredOrSuspended };
  }, [tenants]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tenants;
    return tenants.filter(
      (t) =>
        t.businessName.toLowerCase().includes(q) ||
        t.ownerName.toLowerCase().includes(q) ||
        t.ownerEmail.toLowerCase().includes(q) ||
        t.helpline.toLowerCase().includes(q)
    );
  }, [tenants, search]);

  async function extendPlan(tenant: TenantDoc, days: number, planName: string) {
    setBusyId(tenant.id);
    try {
      const now = new Date();
      const base =
        tenant.expiresAt && tenant.expiresAt > now ? tenant.expiresAt : now;
      const nextExpiry = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);

      await updateDoc(doc(db, "tenants", tenant.id), {
        status: "active",
        plan: planName,
        validUntil: Timestamp.fromDate(nextExpiry),
        updatedAt: Timestamp.now(),
      });

      toast({
        title: "Subscription Updated",
        description: `${tenant.businessName} activated until ${nextExpiry.toLocaleDateString("en-IN")}.`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Update Failed",
        description: err?.message || "Could not update subscription.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function toggleSuspend(tenant: TenantDoc) {
    setBusyId(tenant.id);
    try {
      const nextStatus = tenant.status === "suspended" ? "active" : "suspended";
      await updateDoc(doc(db, "tenants", tenant.id), {
        status: nextStatus,
        updatedAt: Timestamp.now(),
      });
      toast({
        title: nextStatus === "suspended" ? "Operator Suspended" : "Operator Reactivated",
        description: `${tenant.businessName} is now ${nextStatus}.`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Action Failed",
        description: err?.message || "Could not change status.",
      });
    } finally {
      setBusyId(null);
    }
  }

  if (authLoading || loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-teal-600" />
      </div>
    );
  }

  if (userRole !== "Admin" && userRole !== "SuperAdmin") {
    return (
      <div className="p-8 max-w-xl mx-auto text-center space-y-3">
        <ShieldAlert className="h-12 w-12 text-red-500 mx-auto" />
        <h2 className="text-xl font-bold">Super Admin Access Only</h2>
        <p className="text-sm text-muted-foreground">
          Only CableKhata platform administrators can manage SaaS operator subscriptions.
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2.5 text-[#0F2A44]">
            <Crown className="h-7 w-7 text-[#00BFA5]" />
            CableKhata SaaS Operators
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage subscribed cable networks, free trials, renewals, and account access.
          </p>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase">
              Total Operators
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-2xl font-black text-[#0F2A44]">{stats.total}</span>
            <Building2 className="h-5 w-5 text-slate-400" />
          </CardContent>
        </Card>

        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-semibold text-emerald-700 uppercase">
              Active Paid
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-2xl font-black text-emerald-700">{stats.active}</span>
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          </CardContent>
        </Card>

        <Card className="border-sky-200 bg-sky-50/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-semibold text-sky-700 uppercase">
              Free Trials
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-2xl font-black text-sky-700">{stats.trial}</span>
            <Sparkles className="h-5 w-5 text-sky-600" />
          </CardContent>
        </Card>

        <Card className="border-rose-200 bg-rose-50/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-semibold text-rose-700 uppercase">
              Expired / Suspended
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <span className="text-2xl font-black text-rose-700">
              {stats.expiredOrSuspended}
            </span>
            <XCircle className="h-5 w-5 text-rose-600" />
          </CardContent>
        </Card>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search business name, owner, email, or mobile..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      {/* Operator List */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <Card className="p-8 text-center text-muted-foreground">
            No subscribed operators found.
          </Card>
        ) : (
          filtered.map((t) => {
            const now = new Date();
            const isExpired = t.expiresAt ? t.expiresAt < now : false;
            const effectiveStatus =
              t.status === "suspended"
                ? "suspended"
                : isExpired
                ? "expired"
                : t.status;

            const badgeClass =
              effectiveStatus === "active"
                ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                : effectiveStatus === "trial"
                ? "bg-sky-100 text-sky-800 border-sky-200"
                : effectiveStatus === "expired"
                ? "bg-amber-100 text-amber-800 border-amber-200"
                : "bg-rose-100 text-rose-800 border-rose-200";

            const isBusy = busyId === t.id;

            return (
              <Card key={t.id} className="border-slate-200 shadow-xs">
                <CardContent className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-base text-[#0F2A44]">
                        {t.businessName}
                      </h3>
                      <Badge variant="outline" className={`uppercase text-[10px] font-bold ${badgeClass}`}>
                        {effectiveStatus}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px] uppercase">
                        Plan: {t.plan}
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-600">
                      Owner: <span className="font-semibold">{t.ownerName}</span>
                      {t.ownerEmail ? ` • ${t.ownerEmail}` : ""}
                    </p>
                    <div className="flex items-center gap-4 text-xs text-slate-500 flex-wrap pt-0.5">
                      {t.helpline && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 text-teal-600" />
                          {t.helpline}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                        Valid Until:{" "}
                        <strong className="text-slate-700">
                          {t.expiresAt
                            ? t.expiresAt.toLocaleDateString("en-IN", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })
                            : "Lifetime / Not Set"}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      disabled={isBusy}
                      onClick={() => extendPlan(t, 30, "pro")}
                      className="bg-[#0F2A44] hover:bg-[#0F2A44]/90 text-white"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                      ) : (
                        <UserCheck className="h-3.5 w-3.5 mr-1 text-[#00BFA5]" />
                      )}
                      +30 Days
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => extendPlan(t, 365, "pro")}
                    >
                      +1 Year
                    </Button>
                    <Button
                      size="sm"
                      variant={t.status === "suspended" ? "default" : "destructive"}
                      disabled={isBusy}
                      onClick={() => toggleSuspend(t)}
                    >
                      {t.status === "suspended" ? "Reactivate" : "Suspend"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
