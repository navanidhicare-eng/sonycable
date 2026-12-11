"use client";

import React, { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import { useAuth } from "@/hooks/useAuth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { fetchLiveSaasPlans } from "@/lib/saas-plans";
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Crown,
  Eye,
  Layers,
  Loader2,
  MapPin,
  Phone,
  Search,
  ShieldAlert,
  Sparkles,
  Tv,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

interface TenantDoc {
  id: string;
  adminId: string;
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  helpline: string;
  location: string;
  plan: string;
  status: string;
  expiresAt: Date | null;
  createdAt: Date | null;
}

interface OperatorPaymentItem {
  id: string;
  amount: number;
  planName: string;
  status: string;
  gateway: string;
  paidAt: Date | null;
}

interface OperatorDetailsData {
  totalCustomers: number;
  activeCustomers: number;
  expiredCustomers: number;
  cableCustomers: number;
  dthCustomers: number;
  staffCount: number;
  packageCount: number;
  payments: OperatorPaymentItem[];
  totalPaidToUs: number;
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
  const [monthlyPrice, setMonthlyPrice] = useState("299");
  const [monthlyDays, setMonthlyDays] = useState("30");
  const [yearlyPrice, setYearlyPrice] = useState("2999");
  const [yearlyDays, setYearlyDays] = useState("365");
  const [trialDays, setTrialDays] = useState("14");
  const [savingPlans, setSavingPlans] = useState(false);
  const [selectedOperator, setSelectedOperator] = useState<TenantDoc | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [operatorDetails, setOperatorDetails] = useState<OperatorDetailsData | null>(null);

  async function openOperatorDetails(t: TenantDoc) {
    setSelectedOperator(t);
    setDetailsLoading(true);
    setOperatorDetails(null);
    try {
      const targetAdminId = t.adminId || t.id;
      const deniedCollections: string[] = [];

      async function safeQuery(label: string, q: ReturnType<typeof query>) {
        try {
          return await getDocs(q);
        } catch (e: any) {
          if (e?.code === "permission-denied" || String(e?.message || "").includes("permissions")) {
            deniedCollections.push(label);
            return null;
          }
          throw e;
        }
      }

      const [custSnap, staffSnap, pkgSnap, paySnap] = await Promise.all([
        safeQuery("customers", query(collection(db, "customers"), where("adminId", "==", targetAdminId))),
        safeQuery("staff", query(collection(db, "staff"), where("adminId", "==", targetAdminId))),
        safeQuery("packages", query(collection(db, "packages"), where("operatorUid", "==", targetAdminId))),
        safeQuery("saas_payments", query(collection(db, "saas_payments"), where("tenantId", "==", t.id))),
      ]);

      if (deniedCollections.length > 0) {
        toast({
          variant: "destructive",
          title: "Firestore Rules Update Needed",
          description: `Permission denied for: ${deniedCollections.join(", ")}. Please publish latest firestore.rules in Firebase Console.`,
        });
      }

      const now = new Date();
      let activeCustomers = 0;
      let expiredCustomers = 0;
      let cableCustomers = 0;
      let dthCustomers = 0;

      custSnap?.forEach((d) => {
        const data = d.data() as Record<string, any>;
        const exp = parseTs(data.expiryDate);
        if (exp && exp >= now) activeCustomers++;
        else if (exp && exp < now) expiredCustomers++;

        const cType = (data.customerType || "").toString().toUpperCase();
        if (cType === "DTH") dthCustomers++;
        else cableCustomers++;
      });

      const paymentsList: OperatorPaymentItem[] = (paySnap?.docs || [])
        .map((d) => {
          const data = d.data() as Record<string, any>;
          return {
            id: d.id,
            amount: Number(data.amount || 0),
            planName: (data.planName || data.plan || "Subscription").toString(),
            status: (data.status || "pending").toString().toLowerCase(),
            gateway: (data.gateway || data.paymentMethod || "Online").toString(),
            paidAt: parseTs(data.paidAt) || parseTs(data.createdAt),
          };
        })
        .sort((a, b) => (b.paidAt?.getTime() || 0) - (a.paidAt?.getTime() || 0));

      const totalPaidToUs = paymentsList
        .filter((p) => ["paid", "success", "captured"].includes(p.status))
        .reduce((acc, p) => acc + p.amount, 0);

      setOperatorDetails({
        totalCustomers: custSnap?.size ?? 0,
        activeCustomers,
        expiredCustomers,
        cableCustomers,
        dthCustomers,
        staffCount: staffSnap?.size ?? 0,
        packageCount: pkgSnap?.size ?? 0,
        payments: paymentsList,
        totalPaidToUs,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Failed to Load Details",
        description: err?.message || "Could not fetch operator stats.",
      });
    } finally {
      setDetailsLoading(false);
    }
  }

  useEffect(() => {
    fetchLiveSaasPlans().then((cfg) => {
      setMonthlyPrice(String(cfg.monthly.priceInRupees));
      setMonthlyDays(String(cfg.monthly.durationDays));
      setYearlyPrice(String(cfg.yearly.priceInRupees));
      setYearlyDays(String(cfg.yearly.durationDays));
      setTrialDays(String(cfg.trialDays));
    });
  }, []);

  async function savePlanSettings() {
    const mPrice = Math.max(1, parseInt(monthlyPrice, 10) || 299);
    const mDays = Math.max(1, parseInt(monthlyDays, 10) || 30);
    const yPrice = Math.max(1, parseInt(yearlyPrice, 10) || 2999);
    const yDays = Math.max(1, parseInt(yearlyDays, 10) || 365);
    const tDays = Math.max(1, parseInt(trialDays, 10) || 14);

    setSavingPlans(true);
    try {
      await setDoc(
        doc(db, "app_config", "saas_plans"),
        {
          monthlyPrice: mPrice,
          monthlyDays: mDays,
          yearlyPrice: yPrice,
          yearlyDays: yDays,
          trialDays: tDays,
          updatedAt: Timestamp.now(),
        },
        { merge: true }
      );
      toast({
        title: "SaaS Plan Pricing Saved",
        description: `Monthly: ₹${mPrice}/${mDays}d • Yearly: ₹${yPrice}/${yDays}d • Trial: ${tDays}d`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Save Failed",
        description: err?.message || "Could not save SaaS plan pricing.",
      });
    } finally {
      setSavingPlans(false);
    }
  }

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
            location: [data.village, data.mandal, data.district, data.state]
              .map((x) => (x || "").toString().trim())
              .filter(Boolean)
              .join(", "),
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
        t.helpline.toLowerCase().includes(q) ||
        t.location.toLowerCase().includes(q)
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

  if (userRole !== "SuperAdmin") {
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

      {/* SaaS Plan Pricing Settings */}
      <Card className="border-slate-200 bg-slate-50/60">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-bold text-[#0F2A44] flex items-center justify-between gap-2 flex-wrap">
            <span>SaaS Plan Pricing &amp; Free Trial Settings</span>
            <Button
              size="sm"
              disabled={savingPlans}
              onClick={savePlanSettings}
              className="bg-[#0F2A44] hover:bg-[#0F2A44]/90 text-white"
            >
              {savingPlans ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              ) : null}
              Save Pricing
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-600">
                Monthly Price (₹)
              </label>
              <Input
                type="number"
                value={monthlyPrice}
                onChange={(e) => setMonthlyPrice(e.target.value)}
                className="mt-1 bg-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">
                Monthly Days
              </label>
              <Input
                type="number"
                value={monthlyDays}
                onChange={(e) => setMonthlyDays(e.target.value)}
                className="mt-1 bg-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">
                Yearly Price (₹)
              </label>
              <Input
                type="number"
                value={yearlyPrice}
                onChange={(e) => setYearlyPrice(e.target.value)}
                className="mt-1 bg-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">
                Yearly Days
              </label>
              <Input
                type="number"
                value={yearlyDays}
                onChange={(e) => setYearlyDays(e.target.value)}
                className="mt-1 bg-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">
                Free Trial Days
              </label>
              <Input
                type="number"
                value={trialDays}
                onChange={(e) => setTrialDays(e.target.value)}
                className="mt-1 bg-white"
              />
            </div>
          </div>
        </CardContent>
      </Card>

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
              <Card
                key={t.id}
                className="border-slate-200 shadow-xs hover:border-teal-300 transition-colors"
              >
                <CardContent className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div
                    onClick={() => openOperatorDetails(t)}
                    className="space-y-1 min-w-0 flex-1 cursor-pointer group"
                    title="Click to view operator details"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-base text-[#0F2A44] group-hover:text-teal-700 transition-colors">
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
                      {t.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-teal-600" />
                          {t.location}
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
                      variant="outline"
                      onClick={() => openOperatorDetails(t)}
                      className="border-teal-200 text-teal-700 hover:bg-teal-50"
                    >
                      <Eye className="h-3.5 w-3.5 mr-1" />
                      Details
                    </Button>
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

      {/* Operator Details Dialog */}
      <Dialog
        open={!!selectedOperator}
        onOpenChange={(open) => {
          if (!open) setSelectedOperator(null);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {selectedOperator && (
            <>
              <DialogHeader>
                <DialogTitle className="text-xl font-black text-[#0F2A44] flex items-center gap-2 flex-wrap">
                  <Building2 className="h-5 w-5 text-teal-600" />
                  <span>{selectedOperator.businessName}</span>
                  <Badge variant="secondary" className="uppercase text-[10px]">
                    Plan: {selectedOperator.plan}
                  </Badge>
                  <Badge variant="outline" className="uppercase text-[10px]">
                    {selectedOperator.status}
                  </Badge>
                </DialogTitle>
                <DialogDescription asChild>
                  <div className="text-xs text-slate-600 space-y-1 pt-1">
                    <div>
                      Owner: <strong className="text-slate-800">{selectedOperator.ownerName}</strong>
                      {selectedOperator.ownerEmail ? ` • ${selectedOperator.ownerEmail}` : ""}
                      {selectedOperator.helpline ? ` • ${selectedOperator.helpline}` : ""}
                    </div>
                    {selectedOperator.location && (
                      <div className="inline-flex items-center gap-1 text-slate-500">
                        <MapPin className="h-3.5 w-3.5 text-teal-600" />
                        {selectedOperator.location}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-4 pt-1 text-[11px] text-slate-500">
                      <span>
                        Joined:{" "}
                        <strong className="text-slate-700">
                          {selectedOperator.createdAt
                            ? selectedOperator.createdAt.toLocaleDateString("en-IN", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })
                            : "—"}
                        </strong>
                      </span>
                      <span>
                        Valid Until:{" "}
                        <strong className="text-slate-700">
                          {selectedOperator.expiresAt
                            ? selectedOperator.expiresAt.toLocaleDateString("en-IN", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })
                            : "Lifetime / Not Set"}
                        </strong>
                      </span>
                    </div>
                  </div>
                </DialogDescription>
              </DialogHeader>

              {detailsLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
                  <Loader2 className="h-7 w-7 animate-spin text-teal-600" />
                  <p className="text-xs">Loading operator customers &amp; payments...</p>
                </div>
              ) : operatorDetails ? (
                <div className="space-y-5 pt-2">
                  {/* KPI Summary Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                        <Tv className="h-3.5 w-3.5 text-teal-600" />
                        Customers
                      </div>
                      <div className="text-2xl font-black text-[#0F2A44] mt-1">
                        {operatorDetails.totalCustomers}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        {operatorDetails.activeCustomers} Active • {operatorDetails.expiredCustomers} Exp
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[11px] font-semibold text-slate-500">
                        Cable / DTH
                      </div>
                      <div className="text-lg font-black text-[#0F2A44] mt-1">
                        {operatorDetails.cableCustomers} / {operatorDetails.dthCustomers}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        Cable TV • DishTV
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 text-sky-600" />
                        Staff &amp; Packs
                      </div>
                      <div className="text-lg font-black text-[#0F2A44] mt-1">
                        {operatorDetails.staffCount} / {operatorDetails.packageCount}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        Staff • Packages
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                        <CreditCard className="h-3.5 w-3.5" />
                        Paid to App
                      </div>
                      <div className="text-2xl font-black text-emerald-800 mt-1">
                        ₹{operatorDetails.totalPaidToUs.toLocaleString("en-IN")}
                      </div>
                      <div className="text-[10px] text-emerald-700 mt-0.5">
                        {operatorDetails.payments.length} payment(s)
                      </div>
                    </div>
                  </div>

                  {/* App Subscription Payment History */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5 text-teal-600" />
                      App Subscription Payments
                    </h4>
                    {operatorDetails.payments.length === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-500">
                        No subscription payments recorded yet (Trial / Manual activation).
                      </div>
                    ) : (
                      <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                        {operatorDetails.payments.map((p) => (
                          <div
                            key={p.id}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-800 truncate">
                                {p.planName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {p.paidAt
                                  ? p.paidAt.toLocaleDateString("en-IN", {
                                      day: "2-digit",
                                      month: "short",
                                      year: "numeric",
                                    })
                                  : "—"}{" "}
                                • {p.gateway} • <span className="font-mono text-[10px]">{p.id}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <Badge
                                variant="outline"
                                className={
                                  ["paid", "success", "captured"].includes(p.status)
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 uppercase text-[10px]"
                                    : "bg-amber-50 text-amber-700 border-amber-200 uppercase text-[10px]"
                                }
                              >
                                {p.status}
                              </Badge>
                              <span className="font-black text-sm text-[#0F2A44]">
                                ₹{p.amount.toLocaleString("en-IN")}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
