import Link from "next/link";
import { en } from "@/lib/i18n/en";

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-12 text-sm text-text-secondary">
      <Link href="/" className="text-xs text-accent hover:underline">← Back to {en.brand.name}</Link>
      <h1 className="text-3xl font-semibold text-text-primary">Privacy Policy</h1>
      <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
        TODO (Legal Review): Replace this placeholder with counsel-reviewed Privacy Policy before live launch.
      </p>
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-text-primary">1. Data Isolation & Ownership</h2>
        <p>Your trades, tags, notes, and chart screenshots are private and protected by database Row Level Security. You may export all your data as CSV or permanently delete your account at any time in Settings.</p>
      </section>
    </main>
  );
}
