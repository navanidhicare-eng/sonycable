"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import LoginPage from "./login/page";
import { PolicyFooter } from "@/components/policy-footer";
import { Loader2 } from "lucide-react";

export default function Home() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [hasCachedSession, setHasCachedSession] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== "undefined") {
      const cached = !!localStorage.getItem("userRole");
      if (cached) {
        setHasCachedSession(true);
      }
    }
  }, []);

  useEffect(() => {
    if (!mounted) return;

    if (!loading) {
      if (user) {
        router.replace("/dashboard");
      } else {
        // Firebase finished verification and no authenticated user was found
        setHasCachedSession(false);
      }
    } else if (hasCachedSession) {
      // Optimistically prefetch dashboard while Firebase validates the token
      router.prefetch("/dashboard");
    }
  }, [mounted, user, loading, hasCachedSession, router]);

  // If session is being verified or user is already authenticated / cached, show sleek splash screen
  if (!mounted || loading || user || hasCachedSession) {
    return (
      <div className="min-h-screen w-full bg-[#06101B] text-slate-100 flex flex-col items-center justify-center p-4 relative overflow-hidden font-sans">
        {/* Ambient Glow Gradients */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[350px] sm:w-[500px] h-[350px] sm:h-[500px] bg-gradient-to-tr from-[#0F2A44]/40 via-teal-500/15 to-[#00BFA5]/20 rounded-full blur-[120px] pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center justify-center text-center space-y-5 max-w-sm px-4">
          {/* Animated Brand Logo */}
          <div className="relative flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-white p-1.5 shadow-2xl shadow-teal-500/30 animate-pulse ring-2 ring-teal-400/40 overflow-hidden">
            <img
              src="/cablekhata-logo.jpg"
              alt="CableKhata Logo"
              className="w-full h-full object-contain rounded-2xl"
            />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
              CableKhata
            </h1>
            <div className="flex items-center justify-center gap-1.5 text-xs font-bold tracking-wider">
              <span className="text-slate-400">Cable &amp; DTH</span>
              <span className="text-teal-400 font-extrabold text-xs">Billing</span>
              <span className="text-emerald-400 font-extrabold">&amp; Ledger</span>
            </div>
          </div>

          {/* Loading status indicator - matches perfectly between SSR and Client */}
          <div className="flex items-center gap-2.5 px-4 py-2 rounded-full bg-[#0A1929]/90 border border-teal-500/25 text-xs font-medium text-slate-300 shadow-lg">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#00BFA5]" />
            <span suppressHydrationWarning>Verifying session...</span>
          </div>
        </div>

        <div className="absolute bottom-2 inset-x-0 z-10">
          <PolicyFooter dark />
        </div>
      </div>
    );
  }

  // Render Login Page only when definitely unauthenticated
  return <LoginPage />;
}
