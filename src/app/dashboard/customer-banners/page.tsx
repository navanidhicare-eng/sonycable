"use client";

import React from "react";
import Link from "next/link";
import { useAuth } from "@/hooks/useAuth";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import SuperAdminCustomerBanners from "@/components/SuperAdminCustomerBanners";

export default function SuperAdminCustomerBannersPage() {
  const { userRole, loading: authLoading } = useAuth();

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
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Customer Portal Ads &amp; Banners
          </h1>
          <p className="text-xs text-slate-500">
            Manage post-login scrolling notices and bottom promo image banners on the customer Pay &amp; Passbook pages.
          </p>
        </div>
        <Link href="/dashboard">
          <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5">
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Button>
        </Link>
      </div>

      <SuperAdminCustomerBanners />
    </div>
  );
}
