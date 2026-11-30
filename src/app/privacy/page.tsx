import { PolicyPageShell } from "@/components/policy-page-shell";

export default function PrivacyPage() {
  return (
    <PolicyPageShell title="Privacy Policy">
      <p>
        <strong>SONY CABLE &amp; DTH SERVICE</strong> respects your privacy and is committed to
        protecting subscriber information.
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">1. Information We Collect</h2>
      <p>
        We collect only the information necessary to manage your Cable TV / DTH connection and
        billing, including your Name, Customer ID, Set-Top Box (STB) / VC number, Mobile number,
        service address, and payment history.
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">2. Payment Security</h2>
      <p>
        All online payments are processed securely through <strong>Razorpay</strong>. We do not
        store your UPI PIN, debit/credit card numbers, or bank passwords on our servers.
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">3. Data Usage</h2>
      <p>
        Your contact details are used solely for service activation, billing receipts, and support
        communication. We never sell or rent subscriber data to third parties.
      </p>
    </PolicyPageShell>
  );
}
