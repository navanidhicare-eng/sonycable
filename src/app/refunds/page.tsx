import { PolicyPageShell } from "@/components/policy-page-shell";

export default function RefundsPage() {
  return (
    <PolicyPageShell title="Cancellation and Refunds Policy">
      <p>
        At <strong>SONY CABLE &amp; DTH SERVICE</strong>, we strive to ensure accurate billing and
        uninterrupted television service.
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">1. Cancellation</h2>
      <p>
        Once a monthly Cable TV / DTH package recharge is activated on your Set-Top Box, it cannot
        be cancelled mid-cycle as broadcaster/MSO charges are applied immediately.
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">2. Refunds for Duplicate or Failed Payments</h2>
      <p>
        If your bank account was debited twice for the same bill or a payment failed to reflect in
        your account due to a technical issue, please contact us at <strong>+91 9010737882</strong>{" "}
        or <strong>psdgandepalli@gmail.com</strong> with your Razorpay Payment ID / UTR number.
      </p>
      <p>
        Verified duplicate or failed transactions are either adjusted as advance credit in your
        subscriber ledger (at your choice) or refunded to the original payment method within{" "}
        <strong>5–7 business days</strong>.
      </p>
    </PolicyPageShell>
  );
}
