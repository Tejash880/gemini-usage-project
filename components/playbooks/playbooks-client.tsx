"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BookMarked, CheckSquare, Plus, Save, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { computeDashboardMetrics } from "@/lib/metrics";
import { formatPercent, formatProfitFactor, formatRMultiple, formatSignedPnl, getPnlColorClass } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { NotebookNote } from "@/components/notebook/notebook-client";
import type { Tag, Trade } from "@/types/database";

export function PlaybooksClient({
  userId,
  initialTags,
  trades,
  initialPlaybookNotes,
  startingBalance,
  currency,
  timezone,
}: {
  userId: string;
  initialTags: Tag[];
  trades: Trade[];
  initialPlaybookNotes: NotebookNote[];
  startingBalance: number;
  currency: string;
  timezone: string;
}) {
  const [strategyTags, setStrategyTags] = useState<Tag[]>(initialTags.filter((t) => t.kind === "strategy"));
  const [notes, setNotes] = useState<NotebookNote[]>(initialPlaybookNotes);
  const [selectedTagId, setSelectedTagId] = useState<string>(strategyTags[0]?.id ?? "");
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [savingRules, setSavingRules] = useState(false);

  const selectedTag = strategyTags.find((t) => t.id === selectedTagId) ?? strategyTags[0] ?? null;

  const existingNote = useMemo(
    () => (selectedTag ? notes.find((n) => n.folder === "Playbooks" && n.title === selectedTag.name) : undefined),
    [notes, selectedTag]
  );

  const [draftByTag, setDraftByTag] = useState<Record<string, string>>({});
  const currentContent = selectedTag
    ? draftByTag[selectedTag.id] ??
      existingNote?.content ??
      `# ${selectedTag.name} Setup Checklist\n- Market Structure:\n- Entry Trigger:\n- Stop Loss Placement:\n- Take Profit / Management:\n- Avoid Trading When:`
    : "";

  const playbookRows = useMemo(() => {
    return strategyTags.map((tag) => {
      const matching = trades.filter((t) => (t.tags ?? []).some((tg) => tg.id === tag.id));
      const m = computeDashboardMetrics(matching, { startingBalance, timezone });
      return { tag, metrics: m };
    });
  }, [strategyTags, trades, startingBalance, timezone]);

  const activeRow = playbookRows.find((r) => r.tag.id === selectedTag?.id) ?? null;

  async function handleCreatePlaybook(e: React.FormEvent) {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    setCreating(true);
    const supabase = createClient();
    const { data, error } = await supabase
      .from("tags")
      .insert({ user_id: userId, name: clean, kind: "strategy", color: "#3b82f6" })
      .select("*")
      .single();
    setCreating(false);
    if (error || !data) {
      toast.error(error?.message ?? "Could not create playbook strategy tag.");
      return;
    }
    const created = data as Tag;
    setStrategyTags((prev) => [...prev, created]);
    setSelectedTagId(created.id);
    setNewName("");
    toast.success(`Playbook "${clean}" created.`);
  }

  async function handleSaveChecklist() {
    if (!selectedTag) return;
    setSavingRules(true);
    const supabase = createClient();
    const todayIso = new Date().toISOString().slice(0, 10);

    if (existingNote) {
      const { data, error } = await supabase
        .from("notebook_notes")
        .update({ content: currentContent, updated_at: new Date().toISOString() })
        .eq("id", existingNote.id)
        .eq("user_id", userId)
        .select("*")
        .single();
      setSavingRules(false);
      if (error || !data) {
        toast.error(error?.message ?? "Failed to save playbook rules.");
        return;
      }
      setNotes((prev) => prev.map((n) => (n.id === existingNote.id ? (data as NotebookNote) : n)));
    } else {
      const { data, error } = await supabase
        .from("notebook_notes")
        .insert({
          user_id: userId,
          folder: "Playbooks",
          title: selectedTag.name,
          content: currentContent,
          note_date: todayIso,
          is_favorite: false,
          is_trashed: false,
        })
        .select("*")
        .single();
      setSavingRules(false);
      if (error || !data) {
        toast.error(error?.message ?? "Failed to save playbook rules.");
        return;
      }
      setNotes((prev) => [data as NotebookNote, ...prev]);
    }
    toast.success(`Saved rules for ${selectedTag.name}.`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Strategy Playbooks</h1>
          <p className="text-sm text-text-secondary">
            Track edge, expectancy, and written entry/exit rules for every strategy tag.
          </p>
        </div>
        <form onSubmit={handleCreatePlaybook} className="flex items-center gap-2">
          <Input
            placeholder="New playbook (e.g. London Breakout)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="h-9 w-56 text-xs"
          />
          <Button type="submit" size="sm" disabled={creating || !newName.trim()}>
            <Plus className="h-4 w-4" />
            Add Playbook
          </Button>
        </form>
      </div>

      {playbookRows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-text-secondary">
          No strategy tags yet. Create your first playbook above or tag trades in{" "}
          <Link href="/trades" className="text-accent hover:underline">Trade Log</Link>.
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Playbook Cards List */}
          <div className="space-y-3">
            {playbookRows.map(({ tag, metrics }) => {
              const selected = selectedTag?.id === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => setSelectedTagId(tag.id)}
                  className={cn(
                    "w-full rounded-xl border p-4 text-left transition-colors",
                    selected
                      ? "border-accent bg-accent/10"
                      : "border-border bg-surface hover:border-accent/40"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-semibold text-sm">
                      <BookMarked className="h-4 w-4 text-accent" />
                      {tag.name}
                    </span>
                    <span className={cn("font-mono text-sm font-semibold tabular-nums", getPnlColorClass(metrics.netPnl))}>
                      {formatSignedPnl(metrics.netPnl, currency)}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-3 font-mono text-xs text-text-secondary tabular-nums">
                    <span>{metrics.totalTrades} trades</span>
                    <span>WR {formatPercent(metrics.winRate)}</span>
                    <span>PF {formatProfitFactor(metrics.profitFactor)}</span>
                    <span>Avg R {formatRMultiple(metrics.avgRealizedR)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Playbook Detail + Rules Editor */}
          {selectedTag && activeRow && (
            <Card className="lg:col-span-2">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <TrendingUp className="h-5 w-5 text-accent" />
                      {selectedTag.name}
                    </CardTitle>
                    <CardDescription>
                      Live statistics from all closed trades tagged with {selectedTag.name}.
                    </CardDescription>
                  </div>
                  <Button size="sm" onClick={handleSaveChecklist} disabled={savingRules}>
                    <Save className="h-4 w-4" />
                    {savingRules ? "Saving..." : "Save Playbook Rules"}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-border bg-bg p-3">
                    <div className="text-[11px] text-text-secondary">Net P&amp;L</div>
                    <div className={cn("font-mono text-base font-semibold tabular-nums", getPnlColorClass(activeRow.metrics.netPnl))}>
                      {formatSignedPnl(activeRow.metrics.netPnl, currency)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-bg p-3">
                    <div className="text-[11px] text-text-secondary">Win Rate</div>
                    <div className="font-mono text-base font-semibold tabular-nums">{formatPercent(activeRow.metrics.winRate)}</div>
                  </div>
                  <div className="rounded-lg border border-border bg-bg p-3">
                    <div className="text-[11px] text-text-secondary">Expectancy</div>
                    <div className={cn("font-mono text-base font-semibold tabular-nums", getPnlColorClass(activeRow.metrics.expectancy))}>
                      {formatSignedPnl(activeRow.metrics.expectancy, currency)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-bg p-3">
                    <div className="text-[11px] text-text-secondary">Avg R-Multiple</div>
                    <div className="font-mono text-base font-semibold tabular-nums">{formatRMultiple(activeRow.metrics.avgRealizedR)}</div>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="playbook-rules" className="flex items-center gap-1.5 text-xs">
                    <CheckSquare className="h-3.5 w-3.5 text-accent" />
                    Setup Rules, Entry Criteria &amp; Invalidations
                  </Label>
                  <textarea
                    id="playbook-rules"
                    rows={10}
                    value={currentContent}
                    onChange={(e) => setDraftByTag((prev) => ({ ...prev, [selectedTag.id]: e.target.value }))}
                    className="w-full rounded-md border border-border bg-bg p-3 font-mono text-xs leading-relaxed text-text-primary focus-visible:border-accent focus-visible:outline-none"
                  />
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
