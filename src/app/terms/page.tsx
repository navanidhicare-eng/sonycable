import { PolicyPageShell } from "@/components/policy-page-shell";

export default function TermsPage() {
  return (
    <PolicyPageShell title="Terms and Conditions">
      <p>
        Welcome to <strong>SONY CABLE &amp; DTH SERVICE</strong> (accessible at{" "}
        <code>https://cablekhata.navanidhi.org</code>). By accessing this portal or making an online bill
        payment, you agree to be bound by these Terms and Conditions.
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">1. Services</h2>
      <p>
        We provide Cable TV and DTH subscription, package recharge, and billing collection services
        to registered subscribers.
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">2. Payments &amp; Billing</h2>
      <p>
        Subscribers may pay their outstanding due or advance recharge amounts online via UPI, cards,
        or netbanking powered by Razorpay. Please verify your Customer ID and Name before completing
        a payment.
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">3. Account Updates</h2>
      <p>
        Successful payments are automatically credited to the respective subscriber ledger. In case
        of any discrepancy, please contact our helpline at +91 9010737882 with your Transaction ID.
      </p>
    </PolicyPageShell>
  );
}
