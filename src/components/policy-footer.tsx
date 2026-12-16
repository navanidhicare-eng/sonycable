import Link from "next/link";

interface PolicyFooterProps {
  dark?: boolean;
  businessName?: string;
  helpline?: string;
}

export function PolicyFooter({
  dark = false,
  businessName,
  helpline,
}: PolicyFooterProps) {
  const linkClass = dark
    ? "text-slate-400 hover:text-orange-400 transition"
    : "text-slate-500 hover:text-orange-600 transition";
  const displayOrg = (businessName || "").trim() || "SONY CABLE & DTH SERVICE";
  const rawPhone = (helpline || "").trim();
  const displayPhone = rawPhone
    ? rawPhone.startsWith("+")
      ? rawPhone
      : `+91 ${rawPhone}`
    : "+91 9010737882";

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
        © {new Date().getFullYear()} {displayOrg} • Helpline: {displayPhone}
      </p>
    </footer>
  );
}
