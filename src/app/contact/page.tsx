import { PolicyPageShell } from "@/components/policy-page-shell";
import { Mail, MapPin, Phone } from "lucide-react";

export default function ContactPage() {
  return (
    <PolicyPageShell title="Contact Us">
      <p>
        For billing inquiries, package renewals, refunds, or technical support, please reach out to
        us using the details below:
      </p>
      <div className="bg-slate-50 rounded-xl border border-slate-200 p-5 space-y-3 mt-3">
        <p className="font-extrabold text-base text-slate-900">
          SONY CABLE &amp; DTH SERVICE
        </p>
        <div className="flex items-center gap-2.5 text-slate-700">
          <Phone className="w-4 h-4 text-orange-600 flex-shrink-0" />
          <span>Phone / WhatsApp Helpline: <strong>+91 9010737882</strong></span>
        </div>
        <div className="flex items-center gap-2.5 text-slate-700">
          <Mail className="w-4 h-4 text-orange-600 flex-shrink-0" />
          <span>Email: <strong>psdgandepalli@gmail.com</strong></span>
        </div>
        <div className="flex items-center gap-2.5 text-slate-700">
          <MapPin className="w-4 h-4 text-orange-600 flex-shrink-0" />
          <span>Service Area: Anakapalli District, Andhra Pradesh, India</span>
        </div>
      </div>
      <p className="text-xs text-slate-500 pt-2">
        Support Hours: Monday to Sunday, 8:00 AM – 9:00 PM IST.
      </p>
    </PolicyPageShell>
  );
}
