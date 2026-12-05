"use client";

import { useState } from "react";
import { CheckCircle2, Circle, Flame, Play, Plus } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { formatRuleConditionDisplay, parseRuleThreshold } from "@/lib/metrics/rules";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface RuleItem {
  id: string;
  name: string;
  condition: string;
  completedToday: boolean;
  streak: number;
  followRatePct: number;
}

export function ProgressTrackerClient({
  userId,
  todayDateKey,
  todayDisplay,
  initialDayStarted,
  initialRules,
  gridDays,
  todayTradeCount,
  todaySlRate,
  todayPlaybookRate,
  todayNetPnl,
}: {
  userId: string;
  todayDateKey: string;
  todayDisplay: string;
  initialDayStarted: boolean;
  initialRules: RuleItem[];
  gridDays: Array<{ date: string; scorePct: number }>;
  todayTradeCount: number;
  todaySlRate: number;
  todayPlaybookRate: number;
  todayNetPnl: number;
}) {
  const [rules, setRules] = useState<RuleItem[]>(initialRules);
  const [dayStarted, setDayStarted] = useState(initialDayStarted);
  const [saving, setSaving] = useState(false);
  const [newRuleName, setNewRuleName] = useState("");
  const [newRuleType, setNewRuleType] = useState<"custom" | "max_trades" | "max_loss_day" | "max_loss_trade">("custom");
  const [newRuleCondition, setNewRuleCondition] = useState("100%");

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    const name = newRuleName.trim();
    const rawCondition = newRuleCondition.trim() || "Daily";
    if (!name) return;
    // DB CHECK constraint accepts: start_day_by | link_playbook | require_stop_loss | max_loss_trade | max_loss_day | custom
    const dbRuleType = newRuleType === "max_trades" ? "custom" : newRuleType;
    const dbConditionValue =
      newRuleType === "max_trades"
        ? `max_trades:${parseRuleThreshold(rawCondition, 3)}`
        : rawCondition;
    setSaving(true);
    const supabase = createClient();
    const { data, error } = await supabase
      .from("trading_rules")
      .insert({
        user_id: userId,
        name,
        rule_type: dbRuleType,
        condition_value: dbConditionValue,
        is_active: true,
      })
      .select("id, name, rule_type, condition_value")
      .single();
    setSaving(false);
    if (error || !data) {
      toast.error(error?.message ?? "Could not add rule.");
      return;
    }
    const maxTradesLimit = parseRuleThreshold(dbConditionValue, 3);
    const autoDone =
      newRuleType === "max_trades" && todayTradeCount > 0 && todayTradeCount <= maxTradesLimit;
    setRules((prev) => [
      ...prev,
      {
        id: data.id,
        name: data.name,
        condition: formatRuleConditionDisplay(data.rule_type, data.condition_value),
        completedToday: autoDone,
        streak: autoDone ? 1 : 0,
        followRatePct: autoDone ? 100 : 0,
      },
    ]);
    setNewRuleName("");
    toast.success("Rule added.");
  }

  const completedCount = rules.filter((r) => r.completedToday).length;
  const scorePct = rules.length > 0 ? Math.round((completedCount / rules.length) * 100) : 0;

  async function persistCheckin(nextRules: RuleItem[], startedFlag: boolean) {
    setSaving(true);
    const completedIds = nextRules.filter((r) => r.completedToday).map((r) => r.id);
    const nextScore = nextRules.length > 0 ? Number(((completedIds.length / nextRules.length) * 100).toFixed(2)) : 0;

    const supabase = createClient();
    const { error } = await supabase.from("rule_checkins").upsert(
      {
        user_id: userId,
        checkin_date: todayDateKey,
        started_at: startedFlag ? new Date().toISOString() : null,
        completed_rule_ids: completedIds,
        score_pct: nextScore,
      },
      { onConflict: "user_id,checkin_date" }
    );
    setSaving(false);
    if (error) {
      toast.error("Could not save checklist progress.");
    }
  }

  function toggleRule(id: string) {
    const nextRules = rules.map((r) =>
      r.id === id
        ? {
            ...r,
            completedToday: !r.completedToday,
            streak: !r.completedToday ? r.streak + 1 : Math.max(0, r.streak - 1),
          }
        : r
    );
    setRules(nextRules);
    void persistCheckin(nextRules, dayStarted);
  }

  function handleStartDay() {
    const nextRules = rules.map((r, i) =>
      i === 0 ? { ...r, completedToday: true, streak: Math.max(1, r.streak) } : r
    );
    setDayStarted(true);
    setRules(nextRules);
    void persistCheckin(nextRules, true);
    toast.success("Trading day started — checklist saved.");
  }

  // Current consecutive days with >0 completed rule in grid
  let overallStreak = 0;
  for (let i = gridDays.length - 1; i >= 0; i--) {
    const dayScore = gridDays[i]!.date === todayDateKey ? scorePct : gridDays[i]!.scorePct;
    if (dayScore >= 80) overallStreak += 1;
    else if (gridDays[i]!.date !== todayDateKey) break;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Progress Tracker</h1>
          <p className="text-sm text-text-secondary">Build trading discipline with daily rule checklists, streaks, and compliance rates.</p>
        </div>
        {saving && <span className="text-xs text-text-secondary">Saving...</span>}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left column: Streak + Period Score + Today's Progress */}
        <div className="space-y-4 lg:col-span-3">
          <Card className="p-5">
            <div className="text-xs text-text-secondary">Current streak</div>
            <div className="mt-2 flex items-center gap-2 font-mono text-2xl font-semibold">
              <Flame className="h-5 w-5 text-warning" />
              {overallStreak} {overallStreak === 1 ? "day" : "days"}
            </div>
          </Card>

          <Card className="p-5">
            <div className="text-xs text-text-secondary">Current period score</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-accent tabular-nums">{scorePct}%</div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-elevated">
              <div className="h-full bg-profit transition-all" style={{ width: `${scorePct}%` }} />
            </div>
          </Card>

          <Card className="p-5">
            <div className="text-xs text-text-secondary">Today&apos;s progress</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">
              {completedCount}/{rules.length}
            </div>
            <div className="mt-2 text-xs text-text-secondary">
              Today: {todayTradeCount} trade(s) · SL {todaySlRate}% · Playbook {todayPlaybookRate}% · Net ${todayNetPnl.toFixed(2)}
            </div>
          </Card>
        </div>

        {/* Middle column: Daily Checklist */}
        <Card className="flex flex-col justify-between p-5 lg:col-span-4">
          <div>
            <CardTitle className="text-base">Daily Checklist ({todayDisplay})</CardTitle>
            <div className="mt-4 space-y-2.5">
              {rules.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => toggleRule(r.id)}
                  className="flex w-full items-center justify-between rounded-md border border-border bg-bg px-3 py-2.5 text-left text-xs transition hover:border-accent"
                >
                  <span className="flex items-center gap-2">
                    {r.completedToday ? (
                      <CheckCircle2 className="h-4 w-4 text-profit" />
                    ) : (
                      <Circle className="h-4 w-4 text-text-secondary" />
                    )}
                    <span className={r.completedToday ? "text-text-primary" : "text-text-secondary"}>{r.name}</span>
                  </span>
                  <span className="font-mono text-[11px] text-text-secondary">{r.condition}</span>
                </button>
              ))}
            </div>
          </div>
          <Button className="mt-5 w-full" onClick={handleStartDay} disabled={dayStarted}>
            <Play className="h-4 w-4" />
            {dayStarted ? "Day Started" : "Start my day"}
          </Button>
        </Card>

        {/* Right column: GitHub-style Progress Heatmap Grid */}
        <Card className="p-5 lg:col-span-5">
          <CardTitle className="text-base">Consistency Grid (Last 5 Weeks)</CardTitle>
          <div className="mt-4 grid grid-cols-7 gap-1.5">
            {gridDays.map((cell) => {
              const effScore = cell.date === todayDateKey ? scorePct : cell.scorePct;
              const bg =
                effScore >= 80
                  ? "bg-profit border-profit"
                  : effScore >= 40
                    ? "bg-accent/60 border-accent"
                    : effScore > 0
                      ? "bg-accent/30 border-accent/60"
                      : "bg-bg border-border";
              return (
                <div
                  key={cell.date}
                  title={`${cell.date}: ${effScore}%`}
                  className={cn(
                    "flex h-7 items-center justify-center rounded border font-mono text-[10px] text-text-secondary",
                    bg,
                    effScore > 0 && "text-text-primary",
                    cell.date === todayDateKey && "ring-1 ring-accent"
                  )}
                >
                  {cell.date.slice(8)}
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex items-center justify-end gap-1.5 text-[10px] text-text-secondary">
            <span>Less</span>
            <span className="h-3 w-3 rounded bg-bg border border-border" />
            <span className="h-3 w-3 rounded bg-accent/30" />
            <span className="h-3 w-3 rounded bg-accent/60" />
            <span className="h-3 w-3 rounded bg-profit" />
            <span>More</span>
          </div>
        </Card>
      </div>

      {/* Current Rules Table */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Current Rules</CardTitle>
          <form onSubmit={handleAddRule} className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Rule type"
              value={newRuleType}
              onChange={(e) => {
                const t = e.target.value as typeof newRuleType;
                setNewRuleType(t);
                if (t === "max_trades") setNewRuleCondition("3");
                else if (t === "max_loss_day") setNewRuleCondition("$200");
                else if (t === "max_loss_trade") setNewRuleCondition("$100");
                else setNewRuleCondition("100%");
              }}
              className="h-9 rounded-md border border-border bg-bg px-2.5 text-xs text-text-primary"
            >
              <option value="custom">Custom Manual</option>
              <option value="max_trades">Auto: Max Trades/Day</option>
              <option value="max_loss_day">Auto: Max Loss/Day</option>
              <option value="max_loss_trade">Auto: Max Loss/Trade</option>
            </select>
            <Input
              aria-label="New rule name"
              placeholder="Add custom rule..."
              value={newRuleName}
              onChange={(e) => setNewRuleName(e.target.value)}
              className="h-9 w-44 text-xs"
            />
            <Input
              aria-label="Rule condition"
              placeholder="Target (e.g. 3 or $200)"
              value={newRuleCondition}
              onChange={(e) => setNewRuleCondition(e.target.value)}
              className="h-9 w-28 text-xs font-mono"
            />
            <Button type="submit" size="sm" variant="secondary" disabled={saving || !newRuleName.trim()}>
              <Plus className="h-3.5 w-3.5" />
              Add Rule
            </Button>
          </form>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-text-secondary uppercase">
              <tr>
                <th className="p-3">Rule</th>
                <th className="p-3">Condition</th>
                <th className="p-3">Rule Streak</th>
                <th className="p-3">Follow Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rules.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-medium">{r.name}</td>
                  <td className="p-3 font-mono text-text-secondary">{r.condition}</td>
                  <td className="p-3 font-mono">{r.streak}</td>
                  <td className={cn("p-3 font-mono", r.completedToday ? "text-profit" : "text-loss")}>
                    {r.completedToday ? "100%" : `${r.followRatePct}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
