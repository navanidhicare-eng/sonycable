"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import {
  collection,
  doc,
  DocumentData,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  QueryDocumentSnapshot,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  ServerCrash,
  ShieldAlert,
  Trash2,
  Tv,
  X,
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
import { useAuth } from "@/hooks/useAuth";

const PAGE_SIZE = 20;
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

interface PendingNxtItem {
  id: string;
  adminId: string;
  customerId: string;
  customerName: string;
  stbId: string;
  packageName: string;
  amountPaid: number;
  reason: string;
  status: string;
  retryCount: number;
  nextRunAt: Date | null;
  createdAt: Date | null;
}

interface NxtLogItem {
  id: string;
  adminId: string;
  operatorUid: string;
  customerId: string;
  customerName: string;
  stbId: string;
  packageName: string;
  amount: number;
  status: string;
  isSuccess: boolean;
  hasPartialSuccess: boolean;
  activationIds: string[];
  errorMessage: string;
  message: string;
  customerCan?: string;
  validity?: string;
  rawResponse?: string;
  createdAt: Date | null;
}

interface SystemLogItem {
  id: string;
  level: string;
  category: string;
  source: string;
  message: string;
  adminId: string;
  customerId: string;
  orderId: string;
  paymentId: string;
  metadata?: Record<string, unknown>;
  resolved: boolean;
  createdAt: Date | null;
}

function parseDate(val: unknown): Date | null {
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

function fmtDate(d: Date | null): string {
  if (!d) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type LogTab = "pending" | "nxt" | "system";

export default function SuperAdminLogMonitor({
  tenantNames,
}: {
  tenantNames: Record<string, string>;
}) {
  const { toast } = useToast();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<LogTab>("pending");
  const [search, setSearch] = useState("");
  const [levelFilter, setLevelFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  const [pendingNxt, setPendingNxt] = useState<PendingNxtItem[]>([]);
  const [nxtLogs, setNxtLogs] = useState<NxtLogItem[]>([]);
  const [systemLogs, setSystemLogs] = useState<SystemLogItem[]>([]);

  const [loadedTabs, setLoadedTabs] = useState<Record<LogTab, boolean>>({
    pending: false,
    nxt: false,
    system: false,
  });
  const [cursors, setCursors] = useState<
    Record<LogTab, QueryDocumentSnapshot<DocumentData> | null>
  >({
    pending: null,
    nxt: null,
    system: null,
  });
  const [hasMore, setHasMore] = useState<Record<LogTab, boolean>>({
    pending: false,
    nxt: false,
    system: false,
  });
  const [counts, setCounts] = useState({
    pendingCount: 0,
    nxtIssues: 0,
    systemErrors: 0,
    securityAlerts: 0,
  });

  const [loadingTab, setLoadingTab] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [purging, setPurging] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [inspectPayload, setInspectPayload] = useState<{
    title: string;
    subtitle: string;
    body: unknown;
  } | null>(null);

  const loadCounts = useCallback(async () => {
    try {
      const [pendingAgg, nxtAgg, errAgg, secAgg] = await Promise.all([
        getCountFromServer(
          query(
            collection(db, "pending_nxt_activations"),
            where("status", "in", ["pending", "queued", "retry_wait", "manual_action_needed", "processing"])
          )
        ),
        getCountFromServer(
          query(collection(db, "nxt_logs"), where("isSuccess", "==", false))
        ),
        getCountFromServer(
          query(collection(db, "system_logs"), where("resolved", "==", false))
        ),
        getCountFromServer(
          query(
            collection(db, "system_logs"),
            where("resolved", "==", false),
            where("category", "==", "security")
          )
        ).catch(() => null),
      ]);

      setCounts({
        pendingCount: pendingAgg.data().count,
        nxtIssues: nxtAgg.data().count,
        systemErrors: errAgg.data().count,
        securityAlerts: secAgg ? secAgg.data().count : 0,
      });
    } catch (e) {
      console.warn("Log counts fetch warning:", e);
    }
  }, []);

  const fetchTabPage = useCallback(
    async (tab: LogTab, reset = true) => {
      if (reset) setLoadingTab(true);
      else setLoadingMore(true);

      try {
        const colName =
          tab === "pending"
            ? "pending_nxt_activations"
            : tab === "nxt"
              ? "nxt_logs"
              : "system_logs";
        const afterCursor = reset ? null : cursors[tab];
        const q = afterCursor
          ? query(
              collection(db, colName),
              orderBy("createdAt", "desc"),
              startAfter(afterCursor),
              limit(PAGE_SIZE)
            )
          : query(
              collection(db, colName),
              orderBy("createdAt", "desc"),
              limit(PAGE_SIZE)
            );

        const snap = await getDocs(q);
        const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;

        if (tab === "pending") {
          const items: PendingNxtItem[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              adminId: String(data.adminId || ""),
              customerId: String(data.customerId || ""),
              customerName: String(data.customerName || "Customer"),
              stbId: String(data.stbId || ""),
              packageName: String(data.packageName || ""),
              amountPaid: Number(data.amountPaid || 0),
              reason: String(data.reason || ""),
              status: String(data.status || "pending").toLowerCase(),
              retryCount: Number(data.retryCount || 0),
              nextRunAt: parseDate(data.nextRunAt),
              createdAt: parseDate(data.createdAt),
            };
          });
          setPendingNxt((prev) => (reset ? items : [...prev, ...items]));
        } else if (tab === "nxt") {
          const items: NxtLogItem[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              adminId: String(data.adminId || ""),
              operatorUid: String(data.operatorUid || ""),
              customerId: String(data.customerId || ""),
              customerName: String(data.customerName || "Customer"),
              stbId: String(data.stbId || ""),
              packageName: String(data.packageName || ""),
              amount: Number(data.amount || 0),
              status: String(data.status || (data.isSuccess ? "success" : "failed")),
              isSuccess: Boolean(data.isSuccess),
              hasPartialSuccess: Boolean(data.hasPartialSuccess),
              activationIds: Array.isArray(data.activationIds)
                ? data.activationIds.map(String)
                : [],
              errorMessage: String(data.errorMessage || ""),
              message: String(data.message || ""),
              customerCan: data.customerCan ? String(data.customerCan) : undefined,
              validity: data.validity ? String(data.validity) : undefined,
              rawResponse: data.rawResponse ? String(data.rawResponse) : undefined,
              createdAt: parseDate(data.createdAt),
            };
          });
          setNxtLogs((prev) => (reset ? items : [...prev, ...items]));
        } else {
          const items: SystemLogItem[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              level: String(data.level || "warn").toLowerCase(),
              category: String(data.category || "system").toLowerCase(),
              source: String(data.source || ""),
              message: String(data.message || ""),
              adminId: String(data.adminId || ""),
              customerId: String(data.customerId || ""),
              orderId: String(data.orderId || ""),
              paymentId: String(data.paymentId || ""),
              metadata:
                data.metadata && typeof data.metadata === "object"
                  ? (data.metadata as Record<string, unknown>)
                  : undefined,
              resolved: Boolean(data.resolved),
              createdAt: parseDate(data.createdAt),
            };
          });
          setSystemLogs((prev) => (reset ? items : [...prev, ...items]));
        }

        setCursors((prev) => ({ ...prev, [tab]: lastDoc }));
        setHasMore((prev) => ({ ...prev, [tab]: snap.docs.length === PAGE_SIZE }));
        setLoadedTabs((prev) => ({ ...prev, [tab]: true }));
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Could not load logs.";
        toast({ variant: "destructive", title: "Load Failed", description: msg });
      } finally {
        setLoadingTab(false);
        setLoadingMore(false);
      }
    },
    [cursors, toast]
  );

  // Initial lightweight load: counts + only the active tab's first 20 rows
  useEffect(() => {
    loadCounts();
    fetchTabPage("pending", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleTabSwitch(tab: LogTab) {
    setActiveTab(tab);
    setLevelFilter("all");
    if (!loadedTabs[tab]) {
      fetchTabPage(tab, true);
    }
  }

  function handleRefreshActive() {
    loadCounts();
    fetchTabPage(activeTab, true);
  }

  async function retryQueueItem(id: string) {
    if (!user) return;
    setBusyId(id);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/nxt-queue/retry", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ paymentDocId: id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Retry failed.");
      toast({
        variant: data.activated ? "default" : "destructive",
        title: data.activated ? "NXT Recharge Completed!" : "Retry Attempted",
        description: data.message,
      });
      await Promise.all([loadCounts(), fetchTabPage("pending", true)]);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to retry queue item.";
      toast({ variant: "destructive", title: "Retry Error", description: msg });
    } finally {
      setBusyId(null);
    }
  }

  async function markResolved(
    collectionName: "pending_nxt_activations" | "system_logs",
    id: string
  ) {
    setBusyId(id);
    try {
      const now = Timestamp.now();
      const expiresAt = Timestamp.fromDate(new Date(Date.now() + RETENTION_MS));
      await updateDoc(doc(db, collectionName, id), {
        status: "resolved",
        resolved: true,
        resolvedAt: now,
        expiresAt,
      });

      if (collectionName === "pending_nxt_activations") {
        setPendingNxt((prev) =>
          prev.map((item) => (item.id === id ? { ...item, status: "resolved" } : item))
        );
        setCounts((prev) => ({
          ...prev,
          pendingCount: Math.max(0, prev.pendingCount - 1),
        }));
      } else {
        setSystemLogs((prev) =>
          prev.map((item) => (item.id === id ? { ...item, resolved: true } : item))
        );
        setCounts((prev) => ({
          ...prev,
          systemErrors: Math.max(0, prev.systemErrors - 1),
        }));
      }
      toast({ title: "Marked as Resolved (auto-expires in 90 days)" });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to update log status.";
      toast({ variant: "destructive", title: "Update Failed", description: msg });
    } finally {
      setBusyId(null);
    }
  }

  async function purgeExpiredLogs() {
    setPurging(true);
    try {
      const now = Timestamp.now();
      let deletedCount = 0;

      for (const colName of ["system_logs", "nxt_logs", "pending_nxt_activations"] as const) {
        const expiredSnap = await getDocs(
          query(collection(db, colName), where("expiresAt", "<=", now), limit(100))
        );
        if (!expiredSnap.empty) {
          const batch = writeBatch(db);
          expiredSnap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          deletedCount += expiredSnap.size;
        }
      }

      toast({
        title: "Cleanup Complete",
        description:
          deletedCount > 0
            ? `Removed ${deletedCount} expired log record(s) older than 90 days.`
            : "No expired logs (>90 days) found to purge.",
      });
      if (deletedCount > 0) {
        handleRefreshActive();
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Cleanup failed.";
      toast({ variant: "destructive", title: "Cleanup Failed", description: msg });
    } finally {
      setPurging(false);
    }
  }

  const filteredPending = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pendingNxt.filter((p) => {
      if (levelFilter === "pending" && p.status === "resolved") return false;
      if (levelFilter === "manual_action_needed" && p.status !== "manual_action_needed") return false;
      if (levelFilter === "retry_wait" && p.status !== "retry_wait") return false;
      if (levelFilter === "resolved" && p.status !== "resolved") return false;
      if (!q) return true;
      const opName = (tenantNames[p.adminId] || "").toLowerCase();
      return (
        p.customerName.toLowerCase().includes(q) ||
        p.stbId.toLowerCase().includes(q) ||
        p.reason.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        opName.includes(q)
      );
    });
  }, [pendingNxt, search, levelFilter, tenantNames]);

  const filteredNxt = useMemo(() => {
    const q = search.trim().toLowerCase();
    return nxtLogs.filter((n) => {
      if (levelFilter === "failed" && n.isSuccess) return false;
      if (levelFilter === "partial_success" && !n.hasPartialSuccess) return false;
      if (!q) return true;
      const opName = (tenantNames[n.adminId] || "").toLowerCase();
      return (
        n.customerName.toLowerCase().includes(q) ||
        n.stbId.toLowerCase().includes(q) ||
        n.packageName.toLowerCase().includes(q) ||
        n.message.toLowerCase().includes(q) ||
        n.errorMessage.toLowerCase().includes(q) ||
        n.activationIds.some((a) => a.toLowerCase().includes(q)) ||
        opName.includes(q)
      );
    });
  }, [nxtLogs, search, levelFilter, tenantNames]);

  const filteredSystem = useMemo(() => {
    const q = search.trim().toLowerCase();
    return systemLogs.filter((s) => {
      if (levelFilter !== "all" && levelFilter !== "unresolved" && s.level !== levelFilter) {
        return false;
      }
      if (levelFilter === "unresolved" && s.resolved) return false;
      if (categoryFilter !== "all" && s.category !== categoryFilter) return false;
      if (!q) return true;
      const opName = (tenantNames[s.adminId] || "").toLowerCase();
      return (
        s.message.toLowerCase().includes(q) ||
        s.source.toLowerCase().includes(q) ||
        s.orderId.toLowerCase().includes(q) ||
        s.paymentId.toLowerCase().includes(q) ||
        s.customerId.toLowerCase().includes(q) ||
        opName.includes(q)
      );
    });
  }, [systemLogs, search, levelFilter, categoryFilter, tenantNames]);

  return (
    <Card className="border-slate-200 shadow-sm">
      <CardHeader className="pb-3 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#0F2A44] text-teal-300">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-base font-bold text-slate-900">
                Action Required & Exception Monitor
              </CardTitle>
              <p className="text-xs text-slate-500">
                Stores exceptions &amp; security blocks only (90-day auto-expiry) • Paginated 20/page
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={counts.pendingCount > 0 ? "destructive" : "secondary"}
              className="text-xs"
            >
              Pending NXT: {counts.pendingCount}
            </Badge>
            <Badge
              variant={counts.nxtIssues > 0 ? "destructive" : "outline"}
              className="text-xs"
            >
              NXT Issues: {counts.nxtIssues}
            </Badge>
            <Badge
              variant={counts.systemErrors > 0 ? "destructive" : "outline"}
              className="text-xs"
            >
              Unresolved Logs: {counts.systemErrors}
            </Badge>
            {counts.securityAlerts > 0 && (
              <Badge variant="outline" className="text-xs border-amber-300 text-amber-800 bg-amber-50">
                Security: {counts.securityAlerts}
              </Badge>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={handleRefreshActive}
              disabled={loadingTab}
              className="h-7 px-2.5 text-xs gap-1"
            >
              <RefreshCw className={`h-3 w-3 ${loadingTab ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={purgeExpiredLogs}
              disabled={purging}
              title="Delete logs older than 90 days"
              className="h-7 px-2.5 text-xs gap-1 text-slate-600 hover:text-rose-700"
            >
              <Trash2 className="h-3 w-3" />
              {purging ? "Cleaning..." : "Purge >90d"}
            </Button>
          </div>
        </div>

        {/* Tabs & Filters */}
        <div className="flex flex-col lg:flex-row gap-3 lg:items-center justify-between pt-1">
          <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => handleTabSwitch("pending")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === "pending"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Pending NXT Queue ({counts.pendingCount})
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch("nxt")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === "nxt"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              NXT Failures ({counts.nxtIssues})
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch("system")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === "system"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              API & Security ({counts.systemErrors})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter loaded rows..."
                className="pl-8 h-8 text-xs"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {activeTab === "pending" && (
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
              >
                <option value="all">All Status</option>
                <option value="pending">Active / Unresolved</option>
                <option value="retry_wait">Auto-Retry Wait</option>
                <option value="manual_action_needed">Manual Action Needed</option>
                <option value="resolved">Resolved</option>
              </select>
            )}

            {activeTab === "nxt" && (
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
              >
                <option value="all">All Failed / Partial</option>
                <option value="partial_success">Partial Only</option>
                <option value="failed">Failed Only</option>
              </select>
            )}

            {activeTab === "system" && (
              <>
                <select
                  value={levelFilter}
                  onChange={(e) => setLevelFilter(e.target.value)}
                  className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
                >
                  <option value="all">All Levels</option>
                  <option value="unresolved">Unresolved</option>
                  <option value="critical">Critical</option>
                  <option value="error">Error</option>
                  <option value="warn">Warn</option>
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
                >
                  <option value="all">All Categories</option>
                  <option value="payment">Payment</option>
                  <option value="webhook">Webhook</option>
                  <option value="nxt">NXT</option>
                  <option value="saas">SaaS</option>
                  <option value="security">Security</option>
                </select>
              </>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {loadingTab ? (
          <div className="py-12 flex items-center justify-center text-xs text-slate-500 gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading page...
          </div>
        ) : (
          <>
            {/* TAB 1: PENDING NXT ACTIVATIONS */}
            {activeTab === "pending" && (
              <div className="divide-y divide-slate-100">
                {filteredPending.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto mb-2" />
                    No pending NXT activations in queue.
                  </div>
                ) : (
                  filteredPending.map((item) => (
                    <div
                      key={item.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge
                            variant={item.status === "resolved" ? "secondary" : "destructive"}
                            className="text-[10px] uppercase"
                          >
                            {item.status}
                          </Badge>
                          <span className="font-bold text-sm text-slate-900">
                            {item.customerName} (STB: {item.stbId || "N/A"})
                          </span>
                          <span className="text-xs font-semibold text-emerald-700">
                            Paid ₹{item.amountPaid}
                          </span>
                          {item.retryCount > 0 && (
                            <Badge variant="outline" className="text-[10px]">
                              Retries: {item.retryCount}/3
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-slate-600">{item.reason}</p>
                        <p className="text-[11px] text-slate-400">
                          Operator: {tenantNames[item.adminId] || item.adminId || "Unknown"} • Pack:{" "}
                          {item.packageName || "N/A"} • Payment ID: {item.id} • {fmtDate(item.createdAt)}
                          {item.status === "retry_wait" && item.nextRunAt
                            ? ` • Next Auto-Retry: ${fmtDate(item.nextRunAt)}`
                            : ""}
                        </p>
                      </div>
                      {item.status !== "resolved" && (
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="default"
                            disabled={busyId === item.id}
                            onClick={() => retryQueueItem(item.id)}
                            className="h-8 text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
                          >
                            {busyId === item.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              "Retry Now"
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === item.id}
                            onClick={() => markResolved("pending_nxt_activations", item.id)}
                            className="h-8 text-xs"
                          >
                            Mark Resolved
                          </Button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 2: NXT FAILURES */}
            {activeTab === "nxt" && (
              <div className="divide-y divide-slate-100">
                {filteredNxt.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    <Tv className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                    No NXT failures or partial activations recorded.
                  </div>
                ) : (
                  filteredNxt.map((n) => (
                    <div
                      key={n.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge
                            variant={n.hasPartialSuccess ? "outline" : "destructive"}
                            className={`text-[10px] uppercase ${
                              n.hasPartialSuccess
                                ? "border-amber-400 bg-amber-50 text-amber-800"
                                : ""
                            }`}
                          >
                            {n.status}
                          </Badge>
                          <span className="font-bold text-sm text-slate-900">
                            {n.customerName} • STB: {n.stbId}
                          </span>
                          <span className="text-xs font-semibold text-slate-700">
                            ₹{n.amount} ({n.packageName})
                          </span>
                          {n.activationIds.length > 0 && (
                            <Badge variant="outline" className="text-[10px] font-mono">
                              Act: {n.activationIds.join(", ")}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-slate-600">{n.message || n.errorMessage}</p>
                        <p className="text-[11px] text-slate-400">
                          Operator: {tenantNames[n.adminId] || n.adminId || "Unknown"}
                          {n.customerCan ? ` • CAN: ${n.customerCan}` : ""}
                          {n.validity ? ` • Valid: ${n.validity}` : ""} • {fmtDate(n.createdAt)}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs gap-1 shrink-0"
                        onClick={() =>
                          setInspectPayload({
                            title: `NXT Audit Log: ${n.customerName}`,
                            subtitle: `Status: ${n.status} • STB: ${n.stbId}`,
                            body: {
                              id: n.id,
                              adminId: n.adminId,
                              operatorUid: n.operatorUid,
                              activationIds: n.activationIds,
                              errorMessage: n.errorMessage,
                              rawResponse: n.rawResponse,
                            },
                          })
                        }
                      >
                        <Eye className="h-3.5 w-3.5" /> Inspect
                      </Button>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 3: SYSTEM & SECURITY LOGS */}
            {activeTab === "system" && (
              <div className="divide-y divide-slate-100">
                {filteredSystem.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    <Filter className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                    No API errors or security blocks recorded.
                  </div>
                ) : (
                  filteredSystem.map((s) => {
                    const isCrit = s.level === "critical" || s.level === "error";
                    const isWarn = s.level === "warn";
                    return (
                      <div
                        key={s.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge
                              variant={isCrit ? "destructive" : isWarn ? "outline" : "secondary"}
                              className={`text-[10px] uppercase ${
                                isWarn ? "border-amber-400 bg-amber-50 text-amber-800" : ""
                              }`}
                            >
                              {s.level === "critical" && <ServerCrash className="h-3 w-3 mr-1" />}
                              {s.category === "security" && <ShieldAlert className="h-3 w-3 mr-1" />}
                              {isWarn && s.category !== "security" && (
                                <AlertTriangle className="h-3 w-3 mr-1" />
                              )}
                              {s.level}
                            </Badge>
                            <Badge variant="outline" className="text-[10px] uppercase">
                              {s.category}
                            </Badge>
                            <span className="font-mono text-xs font-semibold text-slate-800">
                              {s.source}
                            </span>
                            {s.resolved && (
                              <Badge className="text-[10px] bg-emerald-100 text-emerald-800">
                                Resolved
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-slate-700">{s.message}</p>
                          <p className="text-[11px] text-slate-400">
                            {s.adminId ? `Op: ${tenantNames[s.adminId] || s.adminId} • ` : ""}
                            {s.orderId ? `Order: ${s.orderId} • ` : ""}
                            {s.paymentId ? `Pay: ${s.paymentId} • ` : ""}
                            {fmtDate(s.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {s.metadata && Object.keys(s.metadata).length > 0 && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 text-xs gap-1"
                              onClick={() =>
                                setInspectPayload({
                                  title: `System Log: ${s.source}`,
                                  subtitle: `${s.level.toUpperCase()} • ${s.category}`,
                                  body: s.metadata,
                                })
                              }
                            >
                              <Eye className="h-3.5 w-3.5" /> Details
                            </Button>
                          )}
                          {!s.resolved && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === s.id}
                              onClick={() => markResolved("system_logs", s.id)}
                              className="h-8 text-xs"
                            >
                              {busyId === s.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                "Resolve"
                              )}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Cursor Pagination Footer */}
            {hasMore[activeTab] && (
              <div className="pt-2 flex justify-center">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => fetchTabPage(activeTab, false)}
                  disabled={loadingMore}
                  className="h-8 text-xs gap-1.5"
                >
                  {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {loadingMore ? "Loading..." : `Load Next ${PAGE_SIZE}`}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>

      <Dialog open={Boolean(inspectPayload)} onOpenChange={(o) => !o && setInspectPayload(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base">{inspectPayload?.title}</DialogTitle>
            <DialogDescription className="text-xs">{inspectPayload?.subtitle}</DialogDescription>
          </DialogHeader>
          <pre className="bg-slate-950 text-slate-100 p-3 rounded-lg text-[11px] overflow-auto max-h-80 font-mono">
            {JSON.stringify(inspectPayload?.body ?? {}, null, 2)}
          </pre>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
