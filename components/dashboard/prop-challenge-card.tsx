"use client";

import { useEffect, useState } from "react";
import { Award, Settings2, ShieldAlert } from "lucide-react";
import { formatCurrency, formatPercent, formatSignedPnl, getPnlColorClass } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DashboardMetrics } from "@/lib/metrics";

export interface PropChallengeConfig {
  presetName: string;
  accountSize: number;
  profitTargetPct: number;
  maxDailyLossPct: number;
  maxOverallLossPct: number;
  minTradingDays: number;
}

const PRESETS: PropChallengeConfig[] = [
  { presetName: "50K Phase 1 (8%)", accountSize: 50000, profitTargetPct: 8, maxDailyLossPct: 5, maxOverallLossPct: 10, minTradingDays: 3 },
  { presetName: "50K Phase 2 (5%)", accountSize: 50000, profitTargetPct: 5, maxDailyLossPct: 5, maxOverallLossPct: 10, minTradingDays: 3 },
  { presetName: "100K Phase 1 (8%)", accountSize: 100000, profitTargetPct: 8, maxDailyLossPct: 5, maxOverallLossPct: 10, minTradingDays: 3 },
  { presetName: "5K Challenge (8%)", accountSize: 5000, profitTargetPct: 8, maxDailyLossPct: 5, maxOverallLossPct: 10, minTradingDays: 3 },
];

export function evaluatePropChallenge(metrics: DashboardMetrics, cfg: PropChallengeConfig) {
  const profitTargetAmt = (cfg.accountSize * cfg.profitTargetPct) / 100;
  const maxDailyLossAmt = (cfg.accountSize * cfg.maxDailyLossPct) / 100;
  const maxOverallLossAmt = (cfg.accountSize * cfg.maxOverallLossPct) / 100;

  const profitProgressPct =
    profitTargetAmt > 0 ? Math.max(0, Math.min(100, (metrics.netPnl / profitTargetAmt) * 100)) : 0;
  const dailyLossUsed = Math.max(0, -metrics.todayPnl);
  const dailyUsedPct = maxDailyLossAmt > 0 ? Math.min(100, (dailyLossUsed / maxDailyLossAmt) * 100) : 0;
  const overallDdUsedPct =
    maxOverallLossAmt > 0 ? Math.min(100, (metrics.maxDrawdown / maxOverallLossAmt) * 100) : 0;
  const tradingDays = metrics.calendarHeatmap.length;

  const breached =
    (maxDailyLossAmt > 0 && dailyLossUsed >= maxDailyLossAmt) ||
    (maxOverallLossAmt > 0 && metrics.maxDrawdown >= maxOverallLossAmt);
  const passed =
    !breached && metrics.netPnl >= profitTargetAmt && tradingDays >= cfg.minTradingDays;

  return {
    profitTargetAmt,
    maxDailyLossAmt,
    maxOverallLossAmt,
    profitProgressPct,
    dailyLossUsed,
    dailyUsedPct,
    overallDdUsedPct,
    tradingDays,
    status: breached ? "BREACHED" : passed ? "PASSED" : "IN PROGRESS",
  } as const;
}

export function PropChallengeCard({
  accountKey,
  defaultBalance,
  metrics,
  currency,
}: {
  accountKey: string;
  defaultBalance: number;
  metrics: DashboardMetrics;
  currency: string;
}) {
  const storageKey = `edgelog_prop_cfg_${accountKey}`;
  const initialSize = defaultBalance > 0 ? defaultBalance : 5000;
  const [config, setConfig] = useState<PropChallengeConfig>({
    presetName: "Custom Challenge",
    accountSize: initialSize,
    profitTargetPct: 8,
    maxDailyLossPct: 5,
    maxOverallLossPct: 10,
    minTradingDays: 3,
  });
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        setConfig(JSON.parse(saved) as PropChallengeConfig);
      } else if (defaultBalance > 0) {
        setConfig((prev) => ({ ...prev, accountSize: defaultBalance }));
      }
    } catch {
      // Ignore storage errors
    }
  }, [storageKey, defaultBalance]);

  function updateConfig(next: PropChallengeConfig) {
    setConfig(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }

  const evalRes = evaluatePropChallenge(metrics, config);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Award className="h-4 w-4 text-accent" />
            Prop-Firm Challenge Tracker
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                evalRes.status === "PASSED"
                  ? "bg-profit/20 text-profit"
                  : evalRes.status === "BREACHED"
                    ? "bg-loss/20 text-loss"
                    : "bg-accent/15 text-accent"
              )}
            >
              {evalRes.status}
            </span>
          </CardTitle>
          <CardDescription>
            {config.presetName} · {formatCurrency(config.accountSize, currency)} Account
          </CardDescription>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setEditing((v) => !v)}>
          <Settings2 className="h-3.5 w-3.5" />
          {editing ? "Done" : "Rules"}
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {editing && (
          <div className="space-y-3 rounded-lg border border-border bg-elevated/40 p-3.5">
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.presetName}
                  type="button"
                  onClick={() => updateConfig(p)}
                  className="rounded border border-border bg-bg px-2 py-1 text-[11px] text-text-secondary hover:border-accent hover:text-accent"
                >
                  {p.presetName}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div>
                <Label className="text-[11px]">Account Size</Label>
                <Input
                  type="number"
                  value={config.accountSize}
                  onChange={(e) => updateConfig({ ...config, presetName: "Custom", accountSize: Number(e.target.value) || 0 })}
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Target %</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={config.profitTargetPct}
                  onChange={(e) => updateConfig({ ...config, presetName: "Custom", profitTargetPct: Number(e.target.value) || 0 })}
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Daily Loss %</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={config.maxDailyLossPct}
                  onChange={(e) => updateConfig({ ...config, presetName: "Custom", maxDailyLossPct: Number(e.target.value) || 0 })}
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Max DD %</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={config.maxOverallLossPct}
                  onChange={(e) => updateConfig({ ...config, presetName: "Custom", maxOverallLossPct: Number(e.target.value) || 0 })}
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Min Days</Label>
                <Input
                  type="number"
                  value={config.minTradingDays}
                  onChange={(e) => updateConfig({ ...config, presetName: "Custom", minTradingDays: Number(e.target.value) || 0 })}
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* Profit Target */}
          <div className="rounded-lg border border-border bg-bg p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-secondary">Profit Target ({config.profitTargetPct}%)</span>
              <span className={cn("font-mono font-semibold tabular-nums", getPnlColorClass(metrics.netPnl))}>
                {formatSignedPnl(metrics.netPnl, currency)} / {formatCurrency(evalRes.profitTargetAmt, currency)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-elevated">
              <div className="h-full bg-profit transition-all" style={{ width: `${evalRes.profitProgressPct}%` }} />
            </div>
            <div className="text-[11px] font-mono text-text-secondary tabular-nums">
              {formatPercent(evalRes.profitProgressPct / 100)} toward pass target
            </div>
          </div>

          {/* Daily Loss Buffer */}
          <div className="rounded-lg border border-border bg-bg p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-secondary">Daily Loss Used ({config.maxDailyLossPct}%)</span>
              <span className="font-mono font-semibold tabular-nums text-warning">
                {formatCurrency(evalRes.dailyLossUsed, currency)} / {formatCurrency(evalRes.maxDailyLossAmt, currency)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-elevated">
              <div
                className={cn("h-full transition-all", evalRes.dailyUsedPct >= 80 ? "bg-loss" : "bg-warning")}
                style={{ width: `${evalRes.dailyUsedPct}%` }}
              />
            </div>
            <div className="text-[11px] font-mono text-text-secondary tabular-nums">
              Remaining today: {formatCurrency(Math.max(0, evalRes.maxDailyLossAmt - evalRes.dailyLossUsed), currency)}
            </div>
          </div>

          {/* Overall Drawdown Buffer */}
          <div className="rounded-lg border border-border bg-bg p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-secondary">Max Drawdown ({config.maxOverallLossPct}%)</span>
              <span className="font-mono font-semibold tabular-nums text-loss">
                {formatCurrency(metrics.maxDrawdown, currency)} / {formatCurrency(evalRes.maxOverallLossAmt, currency)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-elevated">
              <div className="h-full bg-loss transition-all" style={{ width: `${evalRes.overallDdUsedPct}%` }} />
            </div>
            <div className="text-[11px] font-mono text-text-secondary tabular-nums">
              Buffer left: {formatCurrency(Math.max(0, evalRes.maxOverallLossAmt - metrics.maxDrawdown), currency)}
            </div>
          </div>

          {/* Min Trading Days */}
          <div className="rounded-lg border border-border bg-bg p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-secondary">Min Trading Days</span>
              <span className="font-mono font-semibold tabular-nums">
                {evalRes.tradingDays} / {config.minTradingDays} days
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-elevated">
              <div
                className="h-full bg-accent transition-all"
                style={{
                  width: `${config.minTradingDays > 0 ? Math.min(100, (evalRes.tradingDays / config.minTradingDays) * 100) : 100}%`,
                }}
              />
            </div>
            <div className="text-[11px] text-text-secondary flex items-center gap-1">
              {evalRes.dailyUsedPct >= 75 && <ShieldAlert className="h-3 w-3 text-loss" />}
              <span>{evalRes.tradingDays >= config.minTradingDays ? "Minimum days satisfied" : `${config.minTradingDays - evalRes.tradingDays} day(s) remaining`}</span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
