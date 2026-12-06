"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import Link from "next/link";
import { PolicyFooter } from "@/components/policy-footer";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import {
  Tv,
  LogIn,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  Receipt,
  Users,
  HandCoins,
  MessageSquare,
  Eye,
  EyeOff,
  Lock,
  User,
  Headphones,
  CreditCard,
  PackageCheck,
  Search,
  X,
  AlertCircle,
  MapPin,
  Loader2,
  Printer,
  BellRing,
  Smartphone,
} from "lucide-react";
import { auth, db } from "@/lib/firebase";
import { signInWithEmailAndPassword, sendPasswordResetEmail } from "firebase/auth";
import { resolveUserSession } from "@/lib/auth/resolve-session";
import { collection, query, where, getDocs, onSnapshot } from "firebase/firestore";
import { useAuth } from "@/hooks/useAuth";

const formSchema = z.object({
  email: z.string().min(1, { message: "Email or Mobile Number is required." }),
  password: z.string().min(1, { message: "Password is required." }),
});

type FormValues = z.infer<typeof formSchema>;

interface PublicCustomerResult {
  id: string;
  name: string;
  mobile: string;
  vcNumber?: string;
  packagePlan?: string;
  monthlyAmount?: number;
  threeMonthAmount?: number;
  sixMonthAmount?: number;
  twelveMonthAmount?: number;
  status: "Active" | "Expired" | "Suspended";
  address?: string;
  village?: string;
  mandal?: string;
  district?: string;
  dealerName?: string;
}

export default function LoginPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { user: currentUser, loading: authLoading } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isNativeApp, setIsNativeApp] = useState(false);

  // Detect if running inside Android APK (Capacitor Native WebView) or Web Browser
  useEffect(() => {
    if (typeof window !== "undefined") {
      const isCapacitorNative = !!(window as any).Capacitor?.isNativePlatform?.();
      const isCapacitorWebview = typeof (window as any).Capacitor !== "undefined" && (window as any).Capacitor?.getPlatform?.() !== "web";
      const isAndroidAppUA = /Capacitor|AndroidApp/i.test(navigator.userAgent);
      const urlParams = new URLSearchParams(window.location.search);
      const forceAppMode = urlParams.get("app") === "true";

      if (isCapacitorNative || isCapacitorWebview || isAndroidAppUA || forceAppMode) {
        setIsNativeApp(true);
      }
    }
  }, []);

  // Auto-redirect already authenticated users directly to Dashboard so they are never logged out unexpectedly
  useEffect(() => {
    if (currentUser) {
      router.replace("/dashboard");
    }
  }, [currentUser, router]);

  // Public Home Search State (Requires BOTH Mobile & VC Number for security)
  const [homeMobileTerm, setHomeMobileTerm] = useState("");
  const [homeVcTerm, setHomeVcTerm] = useState("");
  const [publicSearchResult, setPublicSearchResult] = useState<PublicCustomerResult[]>([]);
  const [isSearchingPublic, setIsSearchingPublic] = useState(false);
  const [publicSearchPerformed, setPublicSearchPerformed] = useState(false);
  const [publicSearchError, setPublicSearchError] = useState<string | null>(null);
  const [publicPackagesMap, setPublicPackagesMap] = useState<Record<string, { m: number; t3: number; t6: number; t12: number }>>({});

  useEffect(() => {
    const qPkgs = collection(db, "packages");
    const unsub = onSnapshot(qPkgs, (snap) => {
      const pMap: Record<string, { m: number; t3: number; t6: number; t12: number }> = {};
      snap.docs.forEach((dDoc) => {
        const d = dDoc.data();
        const pName = d.packageName;
        const m = parseFloat(d.packageAmount || "350") || 350;
        const t3 = d.threeMonthAmount ? parseFloat(d.threeMonthAmount) : m * 3;
        const t6 = d.sixMonthAmount ? parseFloat(d.sixMonthAmount) : m * 6;
        const t12 = d.twelveMonthAmount ? parseFloat(d.twelveMonthAmount) : m * 12;
        if (pName) {
          pMap[pName.toLowerCase()] = { m, t3, t6, t12 };
        }
      });
      setPublicPackagesMap(pMap);
    }, () => {});

    return () => unsub();
  }, []);

  const handlePublicSearch = async () => {
    const mob = homeMobileTerm.trim();
    const vc = homeVcTerm.trim();

    if (!mob || !vc) {
      setPublicSearchError("For account security, please enter BOTH Registered Mobile Number AND VC Number.");
      setPublicSearchPerformed(true);
      setPublicSearchResult([]);
      return;
    }

    setPublicSearchError(null);
    setIsSearchingPublic(true);
    setPublicSearchPerformed(true);

    try {
      const custSnap = await getDocs(collection(db, "dishtv_customers"));
      const allCusts: PublicCustomerResult[] = custSnap.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      })) as PublicCustomerResult[];

      const cleanEnteredMob = mob.replace(/\D/g, "");
      const cleanVc = vc.toLowerCase();

      const filtered = allCusts.filter((c) => {
        const cleanCustMob = (c.mobile || "").replace(/\D/g, "");
        const custVc = (c.vcNumber || "").trim().toLowerCase();

        // Exact dual validation: Both Mobile and VC Number must match
        const mobMatch = cleanCustMob.length > 0 && (cleanCustMob === cleanEnteredMob || cleanCustMob.endsWith(cleanEnteredMob) || cleanEnteredMob.endsWith(cleanCustMob));
        const vcMatch = custVc.length > 0 && (custVc === cleanVc);

        return mobMatch && vcMatch;
      });

      setPublicSearchResult(filtered);
    } catch (err) {
      console.error("Public Search Error:", err);
    } finally {
      setIsSearchingPublic(false);
    }
  };

  const getPublicPackagePrices = (cust: PublicCustomerResult) => {
    const monthly = cust.monthlyAmount || 350;
    const pkgKey = (cust.packagePlan || "").toLowerCase();
    const pkgData = publicPackagesMap[pkgKey];

    const t3 = cust.threeMonthAmount || pkgData?.t3 || (monthly * 3);
    const t6 = cust.sixMonthAmount || pkgData?.t6 || (monthly * 6);
    const t12 = cust.twelveMonthAmount || pkgData?.t12 || (monthly * 12);

    return {
      m1: monthly,
      m3: t3,
      m6: t6,
      m12: t12,
    };
  };

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  async function handleLogin(loginEmail: string, data: FormValues) {
    const userCredential = await signInWithEmailAndPassword(auth, loginEmail, data.password);
    const user = userCredential.user;

    let resolved;
    try {
      resolved = await resolveUserSession(user);
    } catch (err: any) {
      await auth.signOut();
      throw err;
    }

    if (resolved.userRole && resolved.destination) {
      if (typeof window !== "undefined") {
        localStorage.setItem("userRole", resolved.userRole);
        localStorage.setItem("shopName", resolved.shopName);
        localStorage.setItem("userStatus", resolved.userStatus);
      }
      toast({
        title: "Login Successful",
        description: `Welcome back! Redirecting to Dashboard...`,
      });
      router.push(resolved.destination);
    } else {
      await auth.signOut();
      if (typeof window !== "undefined") {
        localStorage.removeItem("userRole");
      }
      throw new Error("auth/unauthorized-user");
    }
  }

  async function handleForgotPassword() {
    const raw = form.getValues("email").trim();
    if (!raw || !raw.includes("@")) {
      toast({
        variant: "destructive",
        title: "Enter Your Email",
        description: "Please enter your registered email address in the Email box first.",
      });
      return;
    }
    try {
      await sendPasswordResetEmail(auth, raw);
      toast({
        title: "Password Reset Email Sent",
        description: `Check ${raw} for the password reset link.`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Reset Failed",
        description: err?.message || "Could not send password reset email.",
      });
    }
  }

  async function onSubmit(data: FormValues) {
    setIsSubmitting(true);

    const trimmedInput = data.email.trim();
    const isEmail = trimmedInput.includes("@");

    let candidateEmails: string[] = [];
    if (isEmail) {
      candidateEmails.push(trimmedInput);
      const prefix = trimmedInput.split("@")[0];
      if (prefix) {
        candidateEmails.push(`${prefix}@sonycable.local`);
      }
    } else {
      candidateEmails.push(`${trimmedInput}@sonycable.local`);
      candidateEmails.push(`${trimmedInput}@gmail.com`);
    }

    let lastError: any = null;
    let loggedIn = false;

    for (const emailToTry of candidateEmails) {
      try {
        await handleLogin(emailToTry, data);
        loggedIn = true;
        break;
      } catch (error: any) {
        lastError = error;
        if (error.message === "auth/account-inactive") {
          break;
        }
      }
    }

    if (!loggedIn && lastError) {
      console.error("Firebase Auth Error:", lastError);
      let errorMessage = "An error occurred during login.";
      if (
        lastError.code === "auth/user-not-found" ||
        lastError.message === "auth/unauthorized-user" ||
        lastError.code === "auth/invalid-credential" ||
        lastError.code === "auth/invalid-email"
      ) {
        errorMessage = "Invalid email, username, or password. Please check your credentials.";
      } else if (lastError.code === "auth/wrong-password") {
        errorMessage = "Incorrect password. Please try again.";
      } else if (lastError.message === "auth/account-inactive") {
        errorMessage = "Your account is currently inactive. Please contact Admin.";
      }

      toast({
        variant: "destructive",
        title: "Login Failed",
        description: errorMessage,
      });
    }

    setIsSubmitting(false);
  }

  // If session is being verified or user is already authenticated, show sleek splash screen
  if (authLoading || currentUser) {
    return (
      <div className="min-h-screen w-full bg-[#06101B] text-slate-100 flex flex-col items-center justify-center p-4 relative overflow-hidden font-sans">
        {/* Ambient Glow Gradients */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[350px] sm:w-[500px] h-[350px] sm:h-[500px] bg-gradient-to-tr from-[#0F2A44]/40 via-teal-500/15 to-[#00BFA5]/20 rounded-full blur-[120px] pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center justify-center text-center space-y-5 max-w-sm px-4">
          {/* Animated Brand Logo */}
          <div className="relative flex items-center justify-center w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-gradient-to-tr from-[#0F2A44] via-teal-600 to-[#00BFA5] shadow-2xl shadow-teal-500/30 animate-pulse ring-1 ring-white/15">
            <Tv className="w-9 h-9 sm:w-11 sm:h-11 text-white" />
            <span className="absolute -top-1 -right-1 flex h-4 w-4">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-4 w-4 bg-emerald-400 border-2 border-[#06101B]"></span>
            </span>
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

          {/* Loading status indicator */}
          <div className="flex items-center gap-2.5 px-4 py-2 rounded-full bg-[#0A1929]/90 border border-teal-500/25 text-xs font-medium text-slate-300 shadow-lg">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#00BFA5]" />
            <span suppressHydrationWarning>Verifying session...</span>
          </div>
        </div>
      </div>
    );
  }

  // 1. Android APK Mode: Render ONLY Login Card (User ID & Password)
  if (isNativeApp) {
    return (
      <div className="min-h-screen w-full bg-[#06101B] text-slate-100 selection:bg-teal-500 selection:text-white flex items-center justify-center p-4 sm:p-6 relative overflow-hidden font-sans">
        {/* Background Ambient Glow Gradients */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[400px] h-[400px] bg-teal-500/15 rounded-full blur-[120px] pointer-events-none" />
        <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[350px] h-[350px] bg-[#0F2A44]/40 rounded-full blur-[120px] pointer-events-none" />

        <div className="w-full max-w-md space-y-6 relative z-10">
          {/* Brand Header for Android APK view */}
          <div className="flex flex-col items-center justify-center text-center space-y-2">
            <div className="relative flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#0F2A44] via-teal-600 to-[#00BFA5] shadow-xl shadow-teal-500/30 ring-1 ring-white/15">
              <Tv className="w-8 h-8 text-white" />
              <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-400"></span>
              </span>
            </div>
            <h1 className="text-xl font-black tracking-tight text-white">CableKhata</h1>
            <div className="flex items-center gap-1 text-xs font-bold tracking-wider">
              <span className="text-teal-400 font-extrabold text-xs">Cable &amp; DTH</span>
              <span className="text-emerald-400 font-extrabold">Billing</span>
              <span className="text-slate-400">• Operator Login</span>
            </div>
          </div>

          {/* Portal Login Card */}
          <Card className="bg-[#0A1929]/95 border-teal-500/25 backdrop-blur-2xl shadow-2xl text-slate-100 rounded-3xl overflow-hidden">
            <CardHeader className="space-y-2 pb-4 text-center border-b border-slate-800/80 bg-[#071320]/80 p-6">
              <div className="mx-auto flex items-center justify-center w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#0F2A44] via-teal-600 to-[#00BFA5] text-white shadow-xl shadow-teal-500/20">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <CardTitle className="text-xl font-black tracking-tight text-white">
                Operator Portal Login
              </CardTitle>
              <CardDescription className="text-slate-400 text-xs">
                Enter your Email / Mobile Number &amp; Password
              </CardDescription>
            </CardHeader>

            <CardContent className="p-6">
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
                  {/* Email or Mobile Field */}
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-slate-300 font-semibold text-xs flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-teal-400" />
                          Email / Mobile Number
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder="Enter email or mobile number"
                            className="bg-[#06101B] border-slate-800 text-white placeholder:text-slate-500 py-5 rounded-xl text-sm focus-visible:ring-2 focus-visible:ring-teal-500"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage className="text-red-400 text-xs" />
                      </FormItem>
                    )}
                  />

                  {/* Password Field */}
                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <div className="flex items-center justify-between">
                          <FormLabel className="text-slate-300 font-semibold text-xs flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5 text-teal-400" />
                            Password
                          </FormLabel>
                          <button
                            type="button"
                            onClick={handleForgotPassword}
                            className="text-xs font-semibold text-teal-400 hover:text-teal-300 transition"
                          >
                            Forgot Password?
                          </button>
                        </div>
                        <FormControl>
                          <div className="relative">
                            <Input
                              type={showPassword ? "text" : "password"}
                              placeholder="••••••••"
                              className="bg-[#06101B] border-slate-800 text-white placeholder:text-slate-500 py-5 pr-10 rounded-xl text-sm focus-visible:ring-2 focus-visible:ring-teal-500"
                              {...field}
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword(!showPassword)}
                              className="absolute right-3 top-3.5 text-slate-400 hover:text-white"
                            >
                              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </FormControl>
                        <FormMessage className="text-red-400 text-xs" />
                      </FormItem>
                    )}
                  />

                  {/* Login Submit Button */}
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-6 rounded-xl bg-gradient-to-r from-[#0F2A44] via-teal-600 to-[#00BFA5] hover:from-[#15395b] hover:to-teal-500 text-white font-bold text-base shadow-lg shadow-teal-500/25 transition-all transform hover:scale-[1.01]"
                  >
                    {isSubmitting ? (
                      <span className="flex items-center gap-2">
                        <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                        Authenticating...
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        <LogIn className="w-5 h-5" /> Sign In to Portal
                      </span>
                    )}
                  </Button>
                </form>
              </Form>
            </CardContent>

            <CardFooter className="bg-slate-950/60 p-4 text-center border-t border-slate-800/80">
              <p className="text-[11px] text-slate-400 w-full flex items-center justify-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>256-bit Encrypted Secure Session</span>
              </p>
            </CardFooter>
          </Card>
        </div>
      </div>
    );
  }

  // 2. Web Browser Mode (Mobile Browser & Desktop/System Browser): Show FULL complete CableKhata Home Page
  return (
    <div className="min-h-screen w-full bg-[#06101B] text-slate-100 selection:bg-teal-500 selection:text-white relative overflow-hidden font-sans">
      {/* Background Ambient Glow Gradients */}
      <div className="absolute top-0 left-1/4 w-[600px] h-[600px] bg-teal-500/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-0 right-1/4 w-[500px] h-[500px] bg-[#0F2A44]/40 rounded-full blur-[140px] pointer-events-none" />

      {/* Top Header / Navigation Bar */}
      <header className="sticky top-0 z-50 backdrop-blur-xl bg-[#06101B]/85 border-b border-teal-500/15 px-4 lg:px-12 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          {/* Logo & Brand */}
          <div className="flex items-center gap-3">
            <div className="relative flex items-center justify-center w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#0F2A44] via-teal-600 to-[#00BFA5] shadow-xl shadow-teal-500/25 ring-1 ring-white/15">
              <Tv className="w-7 h-7 text-white" />
              <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-400 border-2 border-[#06101B]"></span>
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-xl font-black tracking-tight text-white">
                CableKhata
              </span>
              <div className="flex items-center gap-1 text-[11px] font-bold tracking-wider">
                <span className="text-teal-400 font-extrabold text-xs">Cable &amp; DTH</span>
                <span className="text-emerald-400 font-extrabold">Billing Software</span>
              </div>
            </div>
          </div>

          {/* Right Header Status Pill & Helpline */}
          <div className="hidden md:flex items-center gap-4 text-xs font-semibold">
            <div className="flex items-center gap-2 bg-[#0A1929]/90 border border-teal-500/25 px-3 py-1.5 rounded-full text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Cloud Billing &amp; Ledger Active</span>
            </div>
            <div className="flex items-center gap-2 text-slate-300 bg-[#0A1929]/80 px-3.5 py-1.5 rounded-full border border-slate-800">
              <Headphones className="w-3.5 h-3.5 text-[#00BFA5]" />
              <span>Support: +91 90107 37882</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Hero & Login Section */}
      <main className="max-w-7xl mx-auto px-4 lg:px-12 py-8 lg:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left Column: CableKhata SaaS Hero & Features */}
          <div className="lg:col-span-7 space-y-7">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-gradient-to-r from-[#0F2A44]/80 to-teal-500/15 border border-teal-500/30 text-teal-300 text-xs font-bold uppercase tracking-wider">
              <Sparkles className="w-4 h-4 text-[#00BFA5]" />
              <span>CableKhata — Cable &amp; DTH Operator Billing Platform</span>
            </div>

            <div className="space-y-4">
              <h1 className="text-3xl sm:text-5xl font-black text-white tracking-tight leading-tight">
                Smart Billing Software for <br />
                <span className="bg-gradient-to-r from-teal-300 via-[#00BFA5] to-cyan-400 bg-clip-text text-transparent">
                  Cable &amp; DTH Operators
                </span>
              </h1>
              <p className="text-base sm:text-lg text-slate-300 max-w-2xl font-medium leading-relaxed">
                Manage subscribers, STB/VC numbers, monthly recharges, due collections, staff wallets, and WhatsApp bills in one simple app — built for local Cable TV &amp; DTH operators.
              </p>
            </div>

            {/* App Features Highlights (2x3 Grid) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="p-4 rounded-2xl bg-[#0A1929]/85 border border-teal-500/20 flex items-start gap-3">
                <div className="p-2 rounded-xl bg-teal-500/15 text-[#00BFA5] shrink-0">
                  <Tv className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Customer &amp; STB/VC Ledger</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Track every subscriber, box number, package, area, and pending balance.</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#0A1929]/85 border border-teal-500/20 flex items-start gap-3">
                <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 shrink-0">
                  <HandCoins className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">1-Tap Recharge &amp; Collection</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Record cash or UPI payments, add extra service charges, and auto-update dues.</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#0A1929]/85 border border-teal-500/20 flex items-start gap-3">
                <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-400 shrink-0">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">WhatsApp &amp; SMS Receipts</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Send instant Telugu &amp; English payment receipts and digital passbook links.</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#0A1929]/85 border border-teal-500/20 flex items-start gap-3">
                <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
                  <BellRing className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">3-Day Expiry Reminders</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Automatic list of expiring boxes so you never miss a monthly renewal.</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#0A1929]/85 border border-teal-500/20 flex items-start gap-3">
                <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-400 shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Staff &amp; Wallet Settlement</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Assign areas to collection staff, set collection limits, and settle daily cash.</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#0A1929]/85 border border-teal-500/20 flex items-start gap-3">
                <div className="p-2 rounded-xl bg-teal-500/15 text-teal-300 shrink-0">
                  <Printer className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Bluetooth Thermal &amp; PDF Bills</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Print 58mm thermal receipts on the spot or share clean PDF invoices.</p>
                </div>
              </div>
            </div>

            {/* Public Customer Quick Search Box (Dual Input Security) */}
            <div className="bg-gradient-to-br from-[#0A1929]/95 via-[#081523] to-[#06101B] p-5 sm:p-6 rounded-3xl border border-teal-500/30 shadow-2xl space-y-4 backdrop-blur-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 rounded-xl bg-teal-500/15 text-[#00BFA5] border border-teal-500/30">
                    <Search className="w-5 h-5 text-[#00BFA5]" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">
                      Subscriber Balance &amp; Ledger Lookup
                    </h3>
                    <p className="text-xs text-slate-400">
                      Subscribers can enter Registered Mobile Number and VC / STB Number to view due status.
                    </p>
                  </div>
                </div>
                <Badge className="self-start sm:self-center bg-teal-500/15 border-teal-500/30 text-teal-300 text-[11px] px-2.5 py-1 font-semibold">
                  🔒 Secure Lookup
                </Badge>
              </div>

              {/* 2-Column Input Grid: Mobile No & VC No */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider block">
                    📱 Registered Mobile Number
                  </label>
                  <div className="relative">
                    <User className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                    <Input
                      value={homeMobileTerm}
                      onChange={(e) => { setHomeMobileTerm(e.target.value); setPublicSearchError(null); }}
                      onKeyDown={(e) => e.key === "Enter" && handlePublicSearch()}
                      placeholder="e.g. 9848006463"
                      className="bg-[#06101B] border-slate-800 text-white pl-10 pr-4 py-5 text-sm rounded-xl focus-visible:ring-2 focus-visible:ring-teal-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider block">
                    💳 VC / STB Number
                  </label>
                  <div className="relative">
                    <CreditCard className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                    <Input
                      value={homeVcTerm}
                      onChange={(e) => { setHomeVcTerm(e.target.value); setPublicSearchError(null); }}
                      onKeyDown={(e) => e.key === "Enter" && handlePublicSearch()}
                      placeholder="e.g. 123456789"
                      className="bg-[#06101B] border-slate-800 text-white pl-10 pr-4 py-5 text-sm rounded-xl focus-visible:ring-2 focus-visible:ring-teal-500"
                    />
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-1">
                {(homeMobileTerm || homeVcTerm) ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setHomeMobileTerm("");
                      setHomeVcTerm("");
                      setPublicSearchResult([]);
                      setPublicSearchPerformed(false);
                      setPublicSearchError(null);
                    }}
                    className="text-xs text-slate-400 hover:text-white hover:bg-slate-900 rounded-xl px-3"
                  >
                    <X className="w-3.5 h-3.5 mr-1" /> Clear Inputs
                  </Button>
                ) : <div />}

                <Button
                  onClick={handlePublicSearch}
                  disabled={isSearchingPublic || !homeMobileTerm.trim() || !homeVcTerm.trim()}
                  className="bg-gradient-to-r from-[#0F2A44] via-teal-600 to-[#00BFA5] hover:from-[#15395b] hover:to-teal-500 text-white font-bold px-6 py-5 rounded-xl shadow-lg shadow-teal-500/20 text-sm ml-auto"
                >
                  {isSearchingPublic ? "Verifying Account..." : "Search Account"}
                </Button>
              </div>

              {/* Public Search Results or Error Display */}
              {publicSearchPerformed && (
                <div className="pt-2">
                  {publicSearchError ? (
                    <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>{publicSearchError}</span>
                    </div>
                  ) : publicSearchResult.length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800 text-slate-300 text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        No matching account found. Please make sure the entered Mobile Number (<strong className="text-white">{homeMobileTerm}</strong>) and VC Number (<strong className="text-white">{homeVcTerm}</strong>) are correct.
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-4 max-h-[450px] overflow-y-auto pr-1">
                      {publicSearchResult.map((cust) => {
                        const prices = getPublicPackagePrices(cust);
                        return (
                          <div key={cust.id} className="p-4 sm:p-5 rounded-2xl bg-slate-950 border border-amber-500/40 text-slate-100 shadow-xl space-y-4">
                            {/* Header: Customer Name, Status & Mobile */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
                              <div>
                                <div className="flex items-center gap-2">
                                  <h4 className="text-xl font-black text-white">{cust.name}</h4>
                                  <Badge className={cust.status === "Active" ? "bg-emerald-500 text-white font-bold" : "bg-amber-500 text-white font-bold"}>
                                    {cust.status}
                                  </Badge>
                                </div>
                                <p className="text-xs text-slate-400 mt-1 flex items-center gap-1 font-medium">
                                  <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                  <span>{[cust.address || cust.village, cust.mandal, cust.district].filter(Boolean).join(", ") || "Location Registered"}</span>
                                </p>
                              </div>
                              <div className="text-left sm:text-right">
                                <span className="text-[11px] text-slate-400 block font-medium">Registered Mobile</span>
                                <span className="text-base font-bold text-emerald-400">📱 {cust.mobile}</span>
                              </div>
                            </div>

                            {/* Info Grid */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-900/80 p-3 rounded-xl border border-slate-800">
                              <div>
                                <span className="text-slate-400 block font-medium">💳 VC Number</span>
                                <span className="text-sm font-mono font-bold text-purple-300">{cust.vcNumber || "Not Set"}</span>
                              </div>
                              <div>
                                <span className="text-slate-400 block font-medium">📺 Current Package</span>
                                <span className="text-sm font-bold text-blue-300">{cust.packagePlan || "Standard Plan"}</span>
                              </div>
                              <div>
                                <span className="text-slate-400 block font-medium">🏬 Dealer Name</span>
                                <span className="text-sm font-bold text-amber-300">{cust.dealerName || "Navanidhi Digital System"}</span>
                              </div>
                            </div>

                            {/* 1, 3, 6, 12 Month Pack Price Breakdown */}
                            <div className="bg-slate-900/90 p-3.5 rounded-xl border border-orange-500/30">
                              <span className="text-xs font-bold text-amber-400 uppercase tracking-wider block mb-2.5 flex items-center gap-1.5">
                                <PackageCheck className="w-4 h-4 text-orange-400" />
                                Package Price List (1, 3, 6, 12 Months):
                              </span>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                                <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                                  <span className="text-[10px] text-slate-400 block font-medium">1 Month</span>
                                  <span className="text-sm font-black text-emerald-400">₹{prices.m1.toLocaleString()}</span>
                                </div>
                                <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                                  <span className="text-[10px] text-slate-400 block font-medium">3 Months</span>
                                  <span className="text-sm font-black text-blue-400">₹{prices.m3.toLocaleString()}</span>
                                </div>
                                <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                                  <span className="text-[10px] text-slate-400 block font-medium">6 Months</span>
                                  <span className="text-sm font-black text-purple-400">₹{prices.m6.toLocaleString()}</span>
                                </div>
                                <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
                                  <span className="text-[10px] text-slate-400 block font-medium">12 Months (1 Year)</span>
                                  <span className="text-sm font-black text-amber-400">₹{prices.m12.toLocaleString()}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Portal Login Card */}
          </div>

          {/* Right Column: Operator Portal Login & App Overview */}
          <div className="lg:col-span-5 space-y-6">
            {/* Portal Login Card */}
            <Card className="bg-[#0A1929]/95 border-teal-500/25 backdrop-blur-2xl shadow-2xl text-slate-100 rounded-3xl overflow-hidden">
              <CardHeader className="space-y-3 pb-4 text-center border-b border-slate-800/80 bg-[#071320]/80 p-6">
                <div className="mx-auto flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#0F2A44] via-teal-600 to-[#00BFA5] text-white shadow-xl shadow-teal-500/20">
                  <ShieldCheck className="w-7 h-7" />
                </div>
                <div>
                  <CardTitle className="text-2xl font-black tracking-tight text-white">
                    Operator &amp; Admin Login
                  </CardTitle>
                  <CardDescription className="text-slate-400 text-xs mt-1">
                    Sign in with your CableKhata Email / Mobile &amp; Password
                  </CardDescription>
                </div>
              </CardHeader>

              <CardContent className="p-6">
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
                    {/* Email or Mobile Field */}
                    <FormField
                      control={form.control}
                      name="email"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-slate-300 font-semibold text-xs flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-teal-400" />
                            Email / Mobile Number
                          </FormLabel>
                          <FormControl>
                            <div className="relative">
                              <Input
                                placeholder="Enter email or mobile number"
                                className="bg-[#06101B] border-slate-800 text-white placeholder:text-slate-500 py-5 rounded-xl text-sm focus-visible:ring-2 focus-visible:ring-teal-500"
                                {...field}
                              />
                            </div>
                          </FormControl>
                          <FormMessage className="text-red-400 text-xs" />
                        </FormItem>
                      )}
                    />

                    {/* Password Field */}
                    <FormField
                      control={form.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <div className="flex items-center justify-between">
                            <FormLabel className="text-slate-300 font-semibold text-xs flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 text-teal-400" />
                              Password
                            </FormLabel>
                            <button
                              type="button"
                              onClick={handleForgotPassword}
                              className="text-xs font-semibold text-teal-400 hover:text-teal-300 transition"
                            >
                              Forgot Password?
                            </button>
                          </div>
                          <FormControl>
                            <div className="relative">
                              <Input
                                type={showPassword ? "text" : "password"}
                                placeholder="••••••••"
                                className="bg-[#06101B] border-slate-800 text-white placeholder:text-slate-500 py-5 pr-10 rounded-xl text-sm focus-visible:ring-2 focus-visible:ring-teal-500"
                                {...field}
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="absolute right-3 top-3 text-slate-400 hover:text-white"
                              >
                                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                            </div>
                          </FormControl>
                          <FormMessage className="text-red-400 text-xs" />
                        </FormItem>
                      )}
                    />

                    {/* Login Submit Button */}
                    <Button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-6 rounded-xl bg-gradient-to-r from-[#0F2A44] via-teal-600 to-[#00BFA5] hover:from-[#15395b] hover:to-teal-500 text-white font-bold text-base shadow-lg shadow-teal-500/25 transition-all transform hover:scale-[1.01]"
                    >
                      {isSubmitting ? (
                        <span className="flex items-center gap-2">
                          <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                          Authenticating...
                        </span>
                      ) : (
                        <span className="flex items-center justify-center gap-2">
                          <LogIn className="w-5 h-5" /> Sign In to CableKhata
                        </span>
                      )}
                    </Button>
                  </form>
                </Form>
              </CardContent>

              <CardFooter className="bg-[#071320]/80 p-4 text-center border-t border-slate-800/80">
                <p className="text-[11px] text-slate-400 w-full flex items-center justify-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Works for Cable Operators, Staff &amp; SuperAdmin</span>
                </p>
              </CardFooter>
            </Card>

            {/* CableKhata Operator App Highlights Card */}
            <div className="rounded-3xl border border-teal-500/25 bg-gradient-to-br from-[#0F2A44]/80 via-[#0A1929] to-[#06101B] p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-teal-500/20 text-[#00BFA5]">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-white">CableKhata Operator App</h3>
                    <p className="text-[11px] text-teal-300 font-semibold">14-Day Free Trial • No Setup Fee</p>
                  </div>
                </div>
                <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px]">
                  Mobile + Web
                </Badge>
              </div>

              <div className="space-y-2 text-xs text-slate-300">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#00BFA5] shrink-0" />
                  <span>Works offline in low-network areas &amp; syncs automatically</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#00BFA5] shrink-0" />
                  <span>Supports Cable TV, DTH, Broadband &amp; Multi-Month Packs</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#00BFA5] shrink-0" />
                  <span>Instant WhatsApp receipts, complaint tracking &amp; daily reports</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Feature Showcase Grid Section */}
        <section className="mt-14 sm:mt-20 pt-8 sm:pt-12 border-t border-slate-800/80">
          <div className="text-center max-w-2xl mx-auto mb-10 space-y-2">
            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Built for Modern Cable &amp; DTH Networks
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              Replace paper registers and Excel sheets with CableKhata — fast, accurate, and easy for every collection agent.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <Card className="bg-[#0A1929]/80 border-slate-800 text-slate-100 hover:border-teal-500/50 transition-colors">
              <CardContent className="p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center text-[#00BFA5]">
                  <Tv className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-white">Subscriber Ledger</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Manage customer accounts, STB/VC numbers, areas, and monthly due balances in one central hub.
                </p>
              </CardContent>
            </Card>

            <Card className="bg-[#0A1929]/80 border-slate-800 text-slate-100 hover:border-emerald-500/50 transition-colors">
              <CardContent className="p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <HandCoins className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-white">Collections &amp; Wallets</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Record daily cash or UPI collections, manage staff collection limits, and settle balances seamlessly.
                </p>
              </CardContent>
            </Card>

            <Card className="bg-[#0A1929]/80 border-slate-800 text-slate-100 hover:border-cyan-500/50 transition-colors">
              <CardContent className="p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                  <PackageCheck className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-white">Multi-Month Packages</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Automatic 1, 3, 6, and 12-month recharge calculations with operator-defined package rates.
                </p>
              </CardContent>
            </Card>

            <Card className="bg-[#0A1929]/80 border-slate-800 text-slate-100 hover:border-teal-400/50 transition-colors">
              <CardContent className="p-6 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-teal-400/15 border border-teal-400/30 flex items-center justify-center text-teal-300">
                  <Receipt className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-white">WhatsApp, SMS &amp; Print</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Share instant WhatsApp bills, PDF invoices, SMS alerts, and Bluetooth thermal receipts.
                </p>
              </CardContent>
            </Card>
          </div>
        </section>
      </main>

      {/* Footer */}
      <div className="border-t border-slate-800/80 bg-[#050C14] py-4 px-4 lg:px-12 mt-16">
        <PolicyFooter dark />
      </div>
    </div>
  );
}
