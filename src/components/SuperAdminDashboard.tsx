"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { db } from "@/lib/firebase";
import { fetchLiveSaasPlans, SaasPlansConfig } from "@/lib/saas-plans";
import { collection, doc, onSnapshot, Timestamp, updateDoc } from "firebase/firestore";
import {
  Activity,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Crown,
  IndianRupee,
  Loader2,
  MessageCircle,
  ShieldAlert,
  Sparkles,
  Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

interface TenantItem {
  id: string;
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  helpline: string;
  plan: string;
  status: string;
  expiresAt: Date | null;
}

interface PaymentItem {
  id: string;
  amount: number;
  status: string;
  createdAt: Date | null;
}

function parseTs(val: unknown): Date | null {
  if (!val) return null;
  if (typeof (val as { toDate?: () => Date })?.toDate === "function") {
    return (val as { toDate: () => Date }).toDate();
  }
  if (val instanceof Date) return val;
  if (typeof val === "string") {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export default function SuperAdminDashboard() {
  const { toast } = useToast();
  const [tenants, setTenants] = useState<TenantItem[]>([]);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [plans, setPlans] = useState<SaasPlansConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    fetchLiveSaasPlans().then(setPlans).catch(() => {});

    const unsubTenants = onSnapshot(
      collection(db, "tenants"),
      (snap) => {
        const list: TenantItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            businessName: (data.businessName || "Unnamed Network").toString(),
            ownerName: (data.ownerName || "Operator").toString(),
            ownerEmail: (data.ownerEmail || "").toString(),
            helpline: (data.helpline || data.mobile || "").toString(),
            plan: (data.plan || "trial").toString(),
            status: (data.status || "trial").toString(),
            expiresAt: parseTs(data.validUntil) || parseTs(data.trialEndsAt),
          };
        });
        setTenants(list);
        setLoading(false);
      },
      () => setLoading(false)
    );

    const unsubPayments = onSnapshot(
      collection(db, "saas_payments"),
      (snap) => {
        const list: PaymentItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            amount: Number(data.amount || 0),
            status: (data.status || "").toString().toLowerCase(),
            createdAt: parseTs(data.paidAt) || parseTs(data.createdAt),
          };
        });
        setPayments(list);
      },
      () => {}
    );

    return () => {
      unsubTenants();
      unsubPayments();
    };
  }, []);

  const stats = useMemo(() => {
    const now = new Date();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    let active = 0;
    let trial = 0;
    let expiredOrSuspended = 0;
    const attentionList: Array<TenantItem & { daysLeft: number; isExpired: boolean }> = [];

    for (const t of tenants) {
      const exp = t.expiresAt;
      const isExpired =
        t.status === "suspended" ||
        t.status === "expired" ||
        (exp ? exp.getTime() < now.getTime() : false);

      if (isExpired) {
        expiredOrSuspended++;
      } else if (t.status === "active") {
        active++;
      } else {
        trial++;
      }

      if (exp) {
        const diffMs = exp.getTime() - now.getTime();
        const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
        if (isExpired || diffMs <= sevenDaysMs) {
          attentionList.push({ ...t, daysLeft, isExpired });
        }
      } else if (isExpired) {
        attentionList.push({ ...t, daysLeft: -1, isExpired: true });
      }
    }

    attentionList.sort((a, b) => a.daysLeft - b.daysLeft);

    const paidPayments = payments.filter((p) => p.status === "paid");
    const totalRevenue = paidPayments.reduce((sum, p) => sum + p.amount, 0);
    const monthRevenue = paidPayments
      .filter((p) => p.createdAt && p.createdAt >= monthStart)
      .reduce((sum, p) => sum + p.amount, 0);

    return {
      total: tenants.length,
      active,
      trial,
      expiredOrSuspended,
      attentionList,
      totalRevenue,
      monthRevenue,
      paidCount: paidPayments.length,
    };
  }, [tenants, payments]);

  async function quickExtend(tenant: TenantItem, days: number) {
    setBusyId(tenant.id);
    try {
      const now = new Date();
      const base = tenant.expiresAt && tenant.expiresAt > now ? tenant.expiresAt : now;
      const nextExpiry = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
      await updateDoc(doc(db, "tenants", tenant.id), {
        status: "active",
        plan: days >= 365 ? "yearly" : "monthly",
        validUntil: Timestamp.fromDate(nextExpiry),
        updatedAt: Timestamp.now(),
      });
      toast({
        title: "Subscription Extended",
        description: `${tenant.businessName} active until ${nextExpiry.toLocaleDateString("en-IN")}.`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Could not update subscription.";
      toast({ variant: "destructive", title: "Update Failed", description: message });
    } finally {
      setBusyId(null);
    }
  }

  function openWhatsAppReminder(t: TenantItem & { daysLeft: number; isExpired: boolean }) {
    const clean = t.helpline.replace(/\D/g, "");
    const phone = clean.length === 10 ? `91${clean}` : clean;
    if (!phone) return;
    const statusText = t.isExpired
      ? "has expired"
      : `is expiring in ${t.daysLeft} day(s)`;
    const text = encodeURIComponent(
      `Hello ${t.ownerName},\nYour CableKhata subscription for *${t.businessName}* ${statusText}. Please renew to continue uninterrupted service.`
    );
    window.open(`https://wa.me/${phone}?text=${text}`, "_blank", "noopener,noreferrer");
  }

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-teal-600" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white p-1 shadow-md border border-teal-500/30 overflow-hidden shrink-0">
            <img
              src="/cablekhata-logo.jpg"
              alt="CableKhata"
              className="w-full h-full object-contain rounded-lg"
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl md:text-3xl font-black tracking-tight text-slate-900">
                CableKhata
              </h1>
              <Badge className="bg-[#0F2A44] text-teal-300 border border-teal-500/30">
                <Crown className="h-3 w-3 mr-1" /> SuperAdmin
              </Badge>
            </div>
            <p className="text-sm text-slate-500">
              Manage cable operators, subscription renewals, and SaaS revenue.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/dashboard/logs">
            <Button variant="outline" className="gap-2 border-slate-300">
              <Activity className="h-4 w-4 text-slate-700" />
              System Logs
            </Button>
          </Link>
          <Link href="/dashboard/saas-operators">
            <Button className="bg-[#0F2A44] hover:bg-[#163a5c] text-white gap-2">
              Manage All Operators
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200 bg-gradient-to-br from-slate-50 to-white">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-slate-600 text-xs font-semibold uppercase tracking-wider">
              <span>Total Operators</span>
              <Building2 className="h-4 w-4 text-[#0F2A44]" />
            </div>
            <div className="mt-2 text-3xl font-black text-slate-900">{stats.total}</div>
            <p className="text-xs text-slate-500 mt-1">Registered cable networks</p>
          </CardContent>
        </Card>

        <Card className="border-emerald-200/70 bg-gradient-to-br from-emerald-50/70 to-white">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-emerald-700 text-xs font-semibold uppercase tracking-wider">
              <span>Active & Trial</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-3xl font-black text-emerald-900">
              {stats.active + stats.trial}
            </div>
            <p className="text-xs text-emerald-700 mt-1">
              {stats.active} Active • {stats.trial} Trial
            </p>
          </CardContent>
        </Card>

        <Card className="border-rose-200/70 bg-gradient-to-br from-rose-50/70 to-white">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-rose-700 text-xs font-semibold uppercase tracking-wider">
              <span>Expired / Suspended</span>
              <ShieldAlert className="h-4 w-4 text-rose-600" />
            </div>
            <div className="mt-2 text-3xl font-black text-rose-900">
              {stats.expiredOrSuspended}
            </div>
            <p className="text-xs text-rose-700 mt-1">Needs renewal or review</p>
          </CardContent>
        </Card>

        <Card className="border-teal-200/70 bg-gradient-to-br from-teal-50/70 to-white">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-teal-800 text-xs font-semibold uppercase tracking-wider">
              <span>SaaS Revenue</span>
              <IndianRupee className="h-4 w-4 text-teal-600" />
            </div>
            <div className="mt-2 text-3xl font-black text-teal-950">
              ₹{stats.totalRevenue.toLocaleString("en-IN")}
            </div>
            <p className="text-xs text-teal-700 mt-1">
              ₹{stats.monthRevenue.toLocaleString("en-IN")} this month ({stats.paidCount} online)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Plan Pricing Snapshot + Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 border-slate-200">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-amber-600" />
              <CardTitle className="text-base font-bold">
                Expiring Soon & Expired Operators ({stats.attentionList.length})
              </CardTitle>
            </div>
            <Link href="/dashboard/saas-operators" className="text-xs font-semibold text-teal-700 hover:underline">
              View All →
            </Link>
          </CardHeader>
          <CardContent>
            {stats.attentionList.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <CheckCircle2 className="h-9 w-9 text-emerald-500 mx-auto" />
                <p className="font-semibold text-slate-800">All operators are active!</p>
                <p className="text-xs text-slate-500">
                  No operator plans are expiring in the next 7 days.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {stats.attentionList.slice(0, 8).map((t) => (
                  <div
                    key={t.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900">{t.businessName}</span>
                        <Badge
                          variant={t.isExpired ? "destructive" : "secondary"}
                          className="text-[11px]"
                        >
                          {t.status === "suspended"
                            ? "Suspended"
                            : t.isExpired
                              ? "Expired"
                              : `${t.daysLeft}d left`}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-500">
                        {t.ownerName} • {t.ownerEmail || "No email"}
                        {t.helpline ? ` • ${t.helpline}` : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {t.helpline && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openWhatsAppReminder(t)}
                          className="h-8 text-xs gap-1 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Remind
                        </Button>
                      )}
                      <Button
                        size="sm"
                        disabled={busyId === t.id}
                        onClick={() => quickExtend(t, plans?.monthly.durationDays || 30)}
                        className="h-8 text-xs bg-[#0F2A44] hover:bg-[#163a5c] text-white"
                      >
                        {busyId === t.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          `+${plans?.monthly.durationDays || 30} Days`
                        )}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Live SaaS Pricing Card */}
        <Card className="border-slate-200 bg-gradient-to-b from-slate-50 to-white">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-teal-600" />
              Active SaaS Plan Pricing
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500">Monthly Plan</p>
                <p className="text-lg font-black text-slate-900">
                  ₹{plans?.monthly.priceInRupees ?? 299}
                </p>
              </div>
              <Badge variant="outline">{plans?.monthly.durationDays ?? 30} Days</Badge>
            </div>

            <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500">Yearly Plan</p>
                <p className="text-lg font-black text-slate-900">
                  ₹{plans?.yearly.priceInRupees ?? 2999}
                </p>
              </div>
              <Badge variant="outline">{plans?.yearly.durationDays ?? 365} Days</Badge>
            </div>

            <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-500">New Operator Trial</p>
                <p className="text-sm font-bold text-slate-800">Free Trial</p>
              </div>
              <Badge variant="secondary">{plans?.trialDays ?? 14} Days</Badge>
            </div>

            <Link href="/dashboard/saas-operators" className="block pt-1">
              <Button variant="outline" className="w-full gap-2 border-teal-200 text-teal-800 hover:bg-teal-50">
                <Users className="h-4 w-4" />
                Edit Pricing & Manage Operators
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
