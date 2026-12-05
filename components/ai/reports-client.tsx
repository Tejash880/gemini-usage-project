"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, Lock, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { en } from "@/lib/i18n/en";
import { formatDateDisplay } from "@/lib/utils/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MarkdownText } from "@/components/ui/markdown-text";
import type { PlanType, WeeklyReport } from "@/types/database";

export function ReportsClient({ reports, plan }: { reports: WeeklyReport[]; plan: PlanType }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(reports[0]?.id ?? null);
  const [generating, setGenerating] = useState(false);

  const selected = reports.find((r) => r.id === selectedId) ?? reports[0] ?? null;

  async function handleGenerate() {
    setGenerating(true);
    try {
      const res = await fetch("/api/reports/generate", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to generate weekly report.");
        return;
      }
      toast.success("Weekly report generated.");
      router.refresh();
    } catch {
      toast.error("Network error.");
    } finally {
      setGenerating(false);
    }
  }

  if (false && plan !== "pro") {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Weekly AI Reports</h1>
        <Card className="border-accent/30 bg-elevated/40 p-8 text-center">
          <Lock className="mx-auto mb-3 h-7 w-7 text-accent" />
          <CardTitle>Automated Weekly Coaching Reports (Pro)</CardTitle>
          <CardDescription className="mx-auto mt-2 max-w-lg">
            Every Sunday at 18:00 UTC, EdgeLog compares your week against your 30-day baseline, highlights your best and worst trade, scores your discipline, and sets one concrete focus for next week.
          </CardDescription>
          <Button asChild className="mt-5"><Link href="/settings">Upgrade to Pro</Link></Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Weekly AI Reports</h1>
          <p className="text-sm text-text-secondary">Generated every Sunday at 18:00 UTC or on demand.</p>
        </div>
        <Button onClick={handleGenerate} disabled={generating}>
          <Sparkles className="h-4 w-4" />
          {generating ? "Generating..." : "Generate this week's report"}
        </Button>
      </div>

      {reports.length === 0 ? (
        <Card className="p-8 text-center text-sm text-text-secondary">
          No reports yet. Log closed trades this week and click &ldquo;Generate this week&apos;s report&rdquo;.
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            {reports.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedId(r.id)}
                className={`flex w-full items-center gap-3 rounded-lg border p-3.5 text-left transition-colors ${
                  selected?.id === r.id ? "border-accent bg-elevated" : "border-border bg-surface hover:bg-elevated/50"
                }`}
              >
                <FileText className="h-4 w-4 text-accent" />
                <div>
                  <div className="text-sm font-medium">Week of {r.week_start}</div>
                  <div className="text-xs text-text-secondary">
                    Created {formatDateDisplay(r.created_at)}
                  </div>
                </div>
              </button>
            ))}
          </div>

          <Card className="lg:col-span-8">
            <CardHeader>
              <CardTitle>Week of {selected?.week_start}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-sm leading-relaxed text-text-primary">
                {selected?.summary_md ? <MarkdownText content={selected.summary_md} /> : null}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      <p className="text-center text-xs text-text-secondary">{en.brand.aiDisclaimer}</p>
    </div>
  );
}
