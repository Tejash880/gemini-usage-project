import Link from "next/link";
import { en } from "@/lib/i18n/en";

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-12 text-sm text-text-secondary">
      <Link href="/" className="text-xs text-accent hover:underline">← Back to {en.brand.name}</Link>
      <h1 className="text-3xl font-semibold text-text-primary">Terms of Service</h1>
      <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
        TODO (Legal Review): Replace this placeholder with counsel-reviewed Terms of Service before live launch.
      </p>
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-text-primary">1. Educational & Journaling Tool Only</h2>
        <p>{en.brand.disclaimer}</p>
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-text-primary">2. Subscriptions & Billing</h2>
        <p>Pro subscriptions renew automatically through Stripe until canceled via the Customer Portal in Settings. Downgrading preserves your historical trade data in read-only/free-tier mode.</p>
      </section>
    </main>
  );
}
