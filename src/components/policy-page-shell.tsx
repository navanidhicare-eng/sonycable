import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { PolicyFooter } from "./policy-footer";

export function PolicyPageShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between py-8 px-4 sm:px-6">
      <div className="max-w-3xl w-full mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-orange-600 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </Link>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-700">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            SONY CABLE &amp; DTH SERVICE
          </span>
        </div>

        <main className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8 space-y-4">
          <h1 className="text-2xl font-extrabold text-slate-900 border-b border-slate-100 pb-3">
            {title}
          </h1>
          <div className="text-sm text-slate-700 leading-relaxed space-y-3">
            {children}
          </div>
        </main>
      </div>

      <div className="mt-8">
        <PolicyFooter />
      </div>
    </div>
  );
}
