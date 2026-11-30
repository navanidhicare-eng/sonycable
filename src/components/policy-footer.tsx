import Link from "next/link";

export function PolicyFooter({ dark = false }: { dark?: boolean }) {
  const linkClass = dark
    ? "text-slate-400 hover:text-orange-400 transition"
    : "text-slate-500 hover:text-orange-600 transition";

  return (
    <footer className="w-full py-4 px-4 text-center text-[11px] space-y-2">
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 font-medium">
        <Link href="/terms" className={linkClass}>
          Terms and Conditions
        </Link>
        <Link href="/privacy" className={linkClass}>
          Privacy Policy
        </Link>
        <Link href="/shipping" className={linkClass}>
          Shipping Policy
        </Link>
        <Link href="/refunds" className={linkClass}>
          Cancellation and Refunds
        </Link>
        <Link href="/contact" className={linkClass}>
          Contact Us
        </Link>
      </div>
      <p className={dark ? "text-slate-500" : "text-slate-400"}>
        © {new Date().getFullYear()} SONY CABLE &amp; DTH SERVICE • Helpline: +91 9010737882
      </p>
    </footer>
  );
}
