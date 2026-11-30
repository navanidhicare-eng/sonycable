import { PolicyPageShell } from "@/components/policy-page-shell";

export default function ShippingPage() {
  return (
    <PolicyPageShell title="Shipping &amp; Service Delivery Policy">
      <p>
        <strong>SONY CABLE &amp; DTH SERVICE</strong> provides Cable TV and DTH digital television
        subscription and recharge services.
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">1. Digital Service Delivery</h2>
      <p>
        Because our online payments are for monthly Cable TV / DTH subscription renewals and bill
        settlements, <strong>no physical shipping is involved</strong>.
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">2. Activation Timeline</h2>
      <p>
        Upon successful online payment confirmation, your account ledger balance is updated
        immediately and digital service renewal / package activation is processed within{" "}
        <strong>15 minutes to 2 hours</strong> (or immediately during active hours).
      </p>
      <h2 className="text-base font-bold text-slate-900 pt-2">3. Physical Hardware</h2>
      <p>
        New Set-Top Box (STB) or Dish antenna installations, if requested, are delivered and
        installed in person by our local technician at the subscriber&apos;s address within 24–48
        hours.
      </p>
    </PolicyPageShell>
  );
}
