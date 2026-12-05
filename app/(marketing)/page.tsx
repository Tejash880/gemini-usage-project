import Link from "next/link";
import { Activity, ArrowRight, BarChart3, BookOpen, Bot, Check } from "lucide-react";
import { en } from "@/lib/i18n/en";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const FAQS = [
  {
    q: "Which markets does EdgeLog support?",
    a: "Stocks, forex, crypto, futures, options, and custom instruments. You can also override P&L manually for complex options or forex lot sizes.",
  },
  {
    q: "Can I import my broker history?",
    a: "Yes. Upload any CSV up to 5,000 rows, map columns once, and re-import safely with automatic duplicate detection.",
  },
  {
    q: "Is my trading data private?",
    a: "Every table and screenshot bucket is isolated with Postgres Row Level Security. No other user can view or access your trades.",
  },
  {
    q: "Does the AI give trade signals?",
    a: "Never. EdgeLog's AI coach analyzes your execution process, risk management, and psychology—it is strictly educational and not financial advice.",
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-bg text-text-primary">
      <header className="sticky top-0 z-30 border-b border-border bg-bg/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-accent/15 text-accent">
              <Activity className="h-4 w-4" />
            </span>
            {en.brand.name}
          </Link>
          <div className="flex items-center gap-3">
            <Button asChild variant="ghost" size="sm"><Link href="/login">Sign in</Link></Button>
            <Button asChild size="sm"><Link href="/signup">Start free</Link></Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-24 px-4 py-16">
        {/* Hero */}
        <section className="mx-auto max-w-3xl space-y-6 text-center">
          <span className="inline-flex rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-text-secondary">
            Dark-themed Trading Journal + AI Coach
          </span>
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
            Know if you&apos;re actually profitable, when, and why.
          </h1>
          <p className="text-base text-text-secondary sm:text-lg">
            Log any trade in under 30 seconds, import broker CSVs with zero duplicates, track deep R-multiple analytics, and get AI coaching that surfaces your costly habits.
          </p>
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/signup">Start journaling free <ArrowRight className="h-4 w-4" /></Link>
            </Button>
            <Button asChild variant="secondary" size="lg">
              <Link href="#pricing">View pricing</Link>
            </Button>
          </div>

          {/* Product Preview Terminal Card */}
          <div className="mt-10 rounded-xl border border-border bg-surface p-5 text-left shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-border pb-3 text-xs text-text-secondary">
              <span className="font-mono">EDGELOG // PERFORMANCE TERMINAL</span>
              <span className="text-profit font-mono">+$4,820.50 (+14.2R)</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-md border border-border bg-bg p-3">
                <div className="text-[11px] text-text-secondary">Win Rate</div>
                <div className="mt-1 font-mono text-lg font-semibold text-profit tabular-nums">58.4%</div>
              </div>
              <div className="rounded-md border border-border bg-bg p-3">
                <div className="text-[11px] text-text-secondary">Profit Factor</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums">2.18</div>
              </div>
              <div className="rounded-md border border-border bg-bg p-3">
                <div className="text-[11px] text-text-secondary">Expectancy</div>
                <div className="mt-1 font-mono text-lg font-semibold text-profit tabular-nums">+$112.10</div>
              </div>
              <div className="rounded-md border border-border bg-bg p-3">
                <div className="text-[11px] text-text-secondary">AI Leak Alert</div>
                <div className="mt-1 text-xs font-medium text-warning">22% win rate after 2 losses</div>
              </div>
            </div>
          </div>
        </section>

        {/* Three Feature Blocks */}
        <section className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <Card className="card-interactive">
            <CardHeader>
              <BookOpen className="mb-2 h-6 w-6 text-accent" />
              <CardTitle>30-Second Journal</CardTitle>
              <CardDescription>
                Auto-calculated P&L and R-multiple, strategy/emotion/mistake tags, compressed chart screenshots, and a 4-step deduplicated CSV importer.
              </CardDescription>
            </CardHeader>
          </Card>
          <Card className="card-interactive">
            <CardHeader>
              <BarChart3 className="mb-2 h-6 w-6 text-profit" />
              <CardTitle>Deep Analytics Dashboard</CardTitle>
              <CardDescription>
                Equity curve with drawdown overlay, daily P&L calendar heatmap, R-multiple distribution, and breakdowns by weekday, hour, symbol, strategy, and emotion.
              </CardDescription>
            </CardHeader>
          </Card>
          <Card className="card-interactive">
            <CardHeader>
              <Bot className="mb-2 h-6 w-6 text-warning" />
              <CardTitle>AI Performance Coach</CardTitle>
              <CardDescription>
                Process-focused trade reviews (1–10 score), statistical leak detection, streaming coaching chat grounded in your data, and Sunday weekly reports.
              </CardDescription>
            </CardHeader>
          </Card>
        </section>

        {/* Pricing */}
        <section id="pricing" className="space-y-8">
          <div className="text-center">
            <h2 className="text-3xl font-semibold tracking-tight">Simple, transparent pricing</h2>
            <p className="mt-2 text-sm text-text-secondary">Start free. Upgrade when you want unlimited trades, full analytics, and weekly AI coaching.</p>
          </div>
          <div className="mx-auto grid max-w-4xl grid-cols-1 gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Free</CardTitle>
                <div className="font-mono text-3xl font-semibold">$0<span className="text-sm font-normal text-text-secondary">/mo</span></div>
                <CardDescription>Everything you need to build the journaling habit.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <ul className="space-y-2 text-text-secondary">
                  {["30 trades / month", "Core KPIs & equity curve", "1 screenshot per trade", "5 AI trade reviews / month", "10 AI chat messages / month"].map((f) => (
                    <li key={f} className="flex items-center gap-2"><Check className="h-4 w-4 text-profit" />{f}</li>
                  ))}
                </ul>
                <Button asChild variant="secondary" className="mt-4 w-full"><Link href="/signup">Get started free</Link></Button>
              </CardContent>
            </Card>

            <Card className="border-accent">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>Pro</CardTitle>
                  <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-xs font-medium text-accent">7-day free trial</span>
                </div>
                <div className="font-mono text-3xl font-semibold">$15<span className="text-sm font-normal text-text-secondary">/mo or $144/yr</span></div>
                <CardDescription>For active traders serious about discipline and edge.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <ul className="space-y-2 text-text-primary">
                  {["Unlimited trades & full CSV import (5,000 rows)", "All dashboard widgets, heatmap & breakdowns", "5 screenshots per trade", "200 AI reviews, 20 pattern scans, 300 chat msgs/mo", "Automated Sunday Weekly AI Coaching Reports"].map((f) => (
                    <li key={f} className="flex items-center gap-2"><Check className="h-4 w-4 text-profit" />{f}</li>
                  ))}
                </ul>
                <Button asChild className="mt-4 w-full"><Link href="/signup">Start Pro trial</Link></Button>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* FAQ */}
        <section className="mx-auto max-w-3xl space-y-6">
          <h2 className="text-center text-2xl font-semibold tracking-tight">Frequently asked questions</h2>
          <div className="space-y-3">
            {FAQS.map((item) => (
              <Card key={item.q} className="p-5">
                <h3 className="text-sm font-semibold">{item.q}</h3>
                <p className="mt-1.5 text-sm text-text-secondary">{item.a}</p>
              </Card>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-8 text-center text-xs text-text-secondary">
        <div className="mx-auto max-w-6xl space-y-2 px-4">
          <p>{en.brand.disclaimer}</p>
          <div className="flex justify-center gap-4">
            <Link href="/terms" className="hover:text-text-primary">Terms of Service</Link>
            <Link href="/privacy" className="hover:text-text-primary">Privacy Policy</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
