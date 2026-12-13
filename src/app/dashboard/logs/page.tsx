"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { db } from "@/lib/firebase";
import { collection, getDocs } from "firebase/firestore";
import { useAuth } from "@/hooks/useAuth";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import SuperAdminLogMonitor from "@/components/SuperAdminLogMonitor";

export default function SuperAdminLogsPage() {
  const { user, userRole, loading: authLoading } = useAuth();
  const [tenantNames, setTenantNames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (authLoading || !user || userRole !== "SuperAdmin") return;
    getDocs(collection(db, "tenants"))
      .then((snap) => {
        const map: Record<string, string> = {};
        snap.docs.forEach((d) => {
          map[d.id] = String(d.data().businessName || "Unnamed Network");
        });
        setTenantNames(map);
      })
      .catch(() => {});
  }, [authLoading, user, userRole]);

  if (authLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-slate-500" />
      </div>
    );
  }

  if (userRole !== "SuperAdmin") {
    return null;
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Logs & Audit Monitor</h1>
          <p className="text-xs text-slate-500">
            Pending NXT queue, NXT recharge audit, payment webhooks, and security events.
          </p>
        </div>
        <Link href="/dashboard">
          <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5">
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Button>
        </Link>
      </div>

      <SuperAdminLogMonitor tenantNames={tenantNames} />
    </div>
  );
}
