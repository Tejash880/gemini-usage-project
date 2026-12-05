"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Printer, Sparkles } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { computeDashboardMetrics } from "@/lib/metrics";
import { buildReportBreakdown, compareTradeGroups, runMonteCarloSimulation, type CompareFilter } from "@/lib/metrics/reports";
import { formatCurrency, formatPercent, formatProfitFactor, formatRMultiple, formatSignedPnl, getPnlColorClass } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MarkdownText } from "@/components/ui/markdown-text";
import type { Tag, Trade, WeeklyReport } from "@/types/database";

type MainTab = "performance" | "overview" | "day_time" | "symbols" | "compare" | "monte_carlo" | "recaps";
type DayTimeSub = "days" | "months" | "hours" | "duration";
type SymbolSub = "symbols" | "instruments" | "prices";
type CrossMetric = "pnl" | "winRatePct" | "trades";

const EMPTY_FILTER: CompareFilter = { symbol: "", strategy: "", side: "all", outcome: "all", startDate: "", endDate: "" };

export function ReportsSuiteClient({
  trades,
  reports,
  tags = [],
  connections = [],
  startingBalance,
  currency,
  timezone,
}: {
  trades: Trade[];
  reports: WeeklyReport[];
  tags?: Tag[];
  connections?: Array<{ id: string; label: string; firm_name: string; account_login: string; platform: string }>;
  startingBalance: number;
  currency: string;
  timezone: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<MainTab>("performance");
  const [accountId, setAccountId] = useState("all");
  const [dayTimeSub, setDayTimeSub] = useState<DayTimeSub>("days");
  const [symbolSub, setSymbolSub] = useState<SymbolSub>("symbols");
  const [crossMetric, setCrossMetric] = useState<CrossMetric>("pnl");
  const [g1, setG1] = useState<CompareFilter>(EMPTY_FILTER);
  const [g2, setG2] = useState<CompareFilter>(EMPTY_FILTER);
  const [generating, setGenerating] = useState(false);

  const strategyNames = useMemo(() => tags.filter((t) => t.kind === "strategy").map((t) => t.name), [tags]);
  const scopedTrades = useMemo(() => {
    if (accountId === "all") return trades;
    if (accountId === "manual") return trades.filter((t) => !t.connection_id);
    return trades.filter((t) => t.connection_id === accountId);
  }, [trades, accountId]);

  const m = useMemo(() => computeDashboardMetrics(scopedTrades, { startingBalance, timezone }), [scopedTrades, startingBalance, timezone]);
  const dtReport = useMemo(() => buildReportBreakdown(scopedTrades, dayTimeSub, timezone), [scopedTrades, dayTimeSub, timezone]);
  const symReport = useMemo(() => buildReportBreakdown(scopedTrades, symbolSub, timezone), [scopedTrades, symbolSub, timezone]);
  const comparison = useMemo(() => compareTradeGroups(scopedTrades, g1, g2, { startingBalance, timezone }), [scopedTrades, g1, g2, startingBalance, timezone]);
  const monteCarlo = useMemo(() => runMonteCarloSimulation(scopedTrades, { startingBalance }), [scopedTrades, startingBalance]);

  async function generateAiRecap() {
    setGenerating(true);
    try {
      const res = await fetch("/api/reports/generate", { method: "POST" });
      const data = await res.json();
      if (!res.ok) toast.error(data.error ?? "Could not generate report.");
      else { toast.success("Weekly AI report generated."); router.refresh(); }
    } finally {
      setGenerating(false);
    }
  }

  const activeDimReport = tab === "day_time" ? dtReport : symReport;
  const nonEmptyRows = activeDimReport.rows.filter((r) => r.trades > 0);
  const bestRow = [...nonEmptyRows].sort((a, b) => b.netPnl - a.netPnl)[0];
  const worstRow = [...nonEmptyRows].sort((a, b) => a.netPnl - b.netPnl)[0];
  const activeRow = [...nonEmptyRows].sort((a, b) => b.trades - a.trades)[0];
  const bestWrRow = [...nonEmptyRows].sort((a, b) => b.winRatePct - a.winRatePct)[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
        <div className="flex flex-wrap items-center gap-2 no-print">
          <select
            aria-label="Account scope"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="h-9 rounded-md border border-border bg-bg px-2.5 text-xs text-text-primary"
          >
            <option value="all">All accounts</option>
            <option value="manual">Manual / CSV</option>
            {connections.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Export PDF
          </Button>
          <Button size="sm" onClick={generateAiRecap} disabled={generating}>
            <Sparkles className="h-4 w-4" /> {generating ? "Generating..." : "AI Weekly Recap"}
          </Button>
        </div>
      </div>

      {/* Main Report Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3 no-print">
        {([
          ["performance", "Performance"],
          ["overview", "Overview (All Stats)"],
          ["day_time", "Day & Time"],
          ["symbols", "Symbols & Prices"],
          ["compare", "Compare"],
          ["monte_carlo", "Monte Carlo (100T)"],
          ["recaps", "AI Recaps"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition",
              tab === id ? "bg-accent text-white" : "bg-surface text-text-secondary hover:text-text-primary"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. PERFORMANCE TAB */}
      {tab === "performance" && (
        <Card className="p-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <MetricCell label="Net P&L" value={formatSignedPnl(m.netPnl, currency)} cls={getPnlColorClass(m.netPnl)} />
            <MetricCell label="Trade Expectancy" value={formatSignedPnl(m.expectancy, currency)} cls={getPnlColorClass(m.expectancy)} />
            <MetricCell label="Win %" value={formatPercent(m.winRate)} />
            <MetricCell label="Avg Daily Win %" value={formatPercent(m.dayWinRate)} />
            <MetricCell label="Profit Factor" value={formatProfitFactor(m.profitFactor)} />
            <MetricCell label="Avg Planned R" value={m.avgPlannedRR ? `${m.avgPlannedRR}R` : "—"} />
            <MetricCell label="Avg Realized R" value={formatRMultiple(m.avgRealizedR)} />
            <MetricCell label="Avg Hold Time" value={m.avgHoldTimeMins !== null ? `${Math.round(m.avgHoldTimeMins)}m` : "—"} />
            <MetricCell label="Max Drawdown" value={formatCurrency(-m.maxDrawdown, currency)} cls="text-loss" />
            <MetricCell label="Avg Drawdown" value={formatCurrency(-m.avgDrawdown, currency)} cls="text-loss" />
            <MetricCell label="Recovery Factor" value={formatProfitFactor(m.recoveryFactor)} />
            <MetricCell label="Edge Score" value={`${m.edgeScore.overall.toFixed(2)} / 100`} cls="text-accent" />
          </div>
        </Card>
      )}

      {/* 2. OVERVIEW (30+ STATS 2-COLUMN BREAKDOWN) */}
      {tab === "overview" && (
        <Card className="p-5">
          <div className="grid grid-cols-1 gap-x-10 gap-y-1 text-xs md:grid-cols-2">
            {[
              ["Total P&L", formatSignedPnl(m.netPnl, currency)],
              ["Total trading days", String(m.winningDays + m.losingDays + m.breakevenDays)],
              ["Average winning trade", formatCurrency(m.avgWin, currency)],
              ["Winning days", String(m.winningDays)],
              ["Average losing trade", formatCurrency(-m.avgLoss, currency)],
              ["Losing days", String(m.losingDays)],
              ["Total number of trades", String(m.totalTrades)],
              ["Breakeven days", String(m.breakevenDays)],
              ["Number of winning trades", String(m.wins)],
              ["Max consecutive winning days", String(m.maxConsecutiveWinningDays)],
              ["Number of losing trades", String(m.losses)],
              ["Max consecutive losing days", String(m.maxConsecutiveLosingDays)],
              ["Number of breakeven trades", String(m.breakeven)],
              ["Day win %", formatPercent(m.dayWinRate)],
              ["Max consecutive wins", String(m.longestWinStreak)],
              ["Average planned R-Multiple", m.avgPlannedRR ? `${m.avgPlannedRR}R` : "—"],
              ["Max consecutive losses", String(m.longestLossStreak)],
              ["Average realized R-Multiple", formatRMultiple(m.avgRealizedR)],
              ["Largest profit", formatSignedPnl(m.largestWin, currency)],
              ["Trade expectancy", formatSignedPnl(m.expectancy, currency)],
              ["Largest loss", formatSignedPnl(m.largestLoss, currency)],
              ["Max drawdown", formatCurrency(-m.maxDrawdown, currency)],
              ["Average hold time (All)", m.avgHoldTimeMins !== null ? `${Math.round(m.avgHoldTimeMins)}m` : "—"],
              ["Max drawdown, %", formatPercent(m.maxDrawdownPct)],
              ["Profit factor", formatProfitFactor(m.profitFactor)],
              ["Average drawdown", formatCurrency(-m.avgDrawdown, currency)],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between border-b border-border py-2.5">
                <span className="text-text-secondary">{k}</span>
                <span className="font-mono font-medium tabular-nums">{v}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 3 & 4. DAY & TIME / SYMBOLS & PRICES + CROSS ANALYSIS */}
      {(tab === "day_time" || tab === "symbols") && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(tab === "day_time"
                ? ([["days", "Days"], ["months", "Months"], ["hours", "Trade time"], ["duration", "Trade duration"]] as const)
                : ([["symbols", "Symbols"], ["instruments", "Instruments"], ["prices", "Prices"]] as const)
              ).map(([sub, lbl]) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => (tab === "day_time" ? setDayTimeSub(sub as DayTimeSub) : setSymbolSub(sub as SymbolSub))}
                  className={cn(
                    "rounded border px-3 py-1.5 text-xs font-medium",
                    (tab === "day_time" ? dayTimeSub : symbolSub) === sub
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-border bg-surface text-text-secondary"
                  )}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* 4 Highlight Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card className="p-4"><div className="text-[11px] text-text-secondary">Best performing</div><div className="mt-1 font-semibold">{bestRow?.label ?? "—"}</div><div className="font-mono text-xs text-profit">{bestRow ? `${bestRow.trades}t · ${formatSignedPnl(bestRow.netPnl, currency)}` : ""}</div></Card>
            <Card className="p-4"><div className="text-[11px] text-text-secondary">Least performing</div><div className="mt-1 font-semibold">{worstRow?.label ?? "—"}</div><div className="font-mono text-xs text-loss">{worstRow ? `${worstRow.trades}t · ${formatSignedPnl(worstRow.netPnl, currency)}` : ""}</div></Card>
            <Card className="p-4"><div className="text-[11px] text-text-secondary">Most active</div><div className="mt-1 font-semibold">{activeRow?.label ?? "—"}</div><div className="font-mono text-xs text-text-secondary">{activeRow ? `${activeRow.trades} ${activeRow.trades === 1 ? "trade" : "trades"}` : ""}</div></Card>
            <Card className="p-4"><div className="text-[11px] text-text-secondary">Best win rate</div><div className="mt-1 font-semibold">{bestWrRow?.label ?? "—"}</div><div className="font-mono text-xs text-accent">{bestWrRow ? `${bestWrRow.winRatePct}% (${bestWrRow.trades}t)` : ""}</div></Card>
          </div>

          {/* Summary Table */}
          <Card>
            <div className="w-full overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-elevated/60 uppercase text-text-secondary whitespace-nowrap">
                  <tr>
                    <th className="px-3 py-2.5">Bucket</th>
                    <th className="px-3 py-2.5 text-right">Win %</th>
                    <th className="px-3 py-2.5 text-right">Net P&amp;L</th>
                    <th className="px-3 py-2.5 text-right">Trades</th>
                    <th className="px-3 py-2.5 text-right">Avg Vol</th>
                    <th className="px-3 py-2.5 text-right">Avg Win</th>
                    <th className="px-3 py-2.5 text-right">Avg Loss</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono tabular-nums whitespace-nowrap">
                  {activeDimReport.rows.map((r) => (
                    <tr key={r.label}>
                      <td className="px-3 py-2.5 font-sans font-medium">{r.label}</td>
                      <td className="px-3 py-2.5 text-right">{r.winRatePct}%</td>
                      <td className={cn("px-3 py-2.5 text-right font-semibold", getPnlColorClass(r.netPnl))}>{formatSignedPnl(r.netPnl, currency)}</td>
                      <td className="px-3 py-2.5 text-right">{r.trades}</td>
                      <td className="px-3 py-2.5 text-right">{r.avgVolume}</td>
                      <td className="px-3 py-2.5 text-right text-profit">{formatCurrency(r.avgWin, currency)}</td>
                      <td className="px-3 py-2.5 text-right text-loss">{formatCurrency(r.avgLoss, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Cross Analysis Matrix */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Cross Analysis</CardTitle>
              <div className="flex gap-1">
                {([["winRatePct", "Win rate"], ["pnl", "P&L"], ["trades", "Trades"]] as const).map(([k, lbl]) => (
                  <button key={k} type="button" onClick={() => setCrossMetric(k)} className={cn("rounded border px-2.5 py-1 text-xs", crossMetric === k ? "border-accent bg-accent/15 text-accent" : "border-border bg-bg text-text-secondary")}>{lbl}</button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-right font-mono text-xs tabular-nums">
                <thead className="border-b border-border text-text-secondary">
                  <tr>
                    <th className="p-2 text-left font-sans">Row</th>
                    {activeDimReport.cross.colLabels.map((c) => <th key={c} className="p-2">{c}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {activeDimReport.cross.rowLabels.map((rl) => (
                    <tr key={rl}>
                      <td className="p-2 text-left font-sans font-medium">{rl}</td>
                      {activeDimReport.cross.colLabels.map((cl) => {
                        const cell = activeDimReport.cross.cells[rl]?.[cl] ?? { pnl: 0, trades: 0, winRatePct: 0 };
                        const bg = cell.trades === 0 ? "" : cell.pnl > 0 ? "bg-profit/20 text-profit" : cell.pnl < 0 ? "bg-loss/20 text-loss" : "";
                        const val = crossMetric === "pnl" ? formatSignedPnl(cell.pnl, currency) : crossMetric === "winRatePct" ? `${cell.winRatePct}%` : String(cell.trades);
                        return <td key={cl} className={cn("p-2", bg)}>{cell.trades === 0 ? "$0" : val}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 5. COMPARE TAB (Group #1 vs Group #2) */}
      {tab === "compare" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <CompareFilterBox title="Group #1" value={g1} strategies={strategyNames} onChange={setG1} />
            <CompareFilterBox title="Group #2" value={g2} strategies={strategyNames} onChange={setG2} />
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-elevated/60 uppercase text-text-secondary">
                <tr><th className="p-3">Metric</th><th className="p-3 text-right">Group #1</th><th className="p-3 text-right">Group #2</th></tr>
              </thead>
              <tbody className="divide-y divide-border font-mono tabular-nums">
                {[
                  ["Total Trades", String(comparison.group1.totalTrades), String(comparison.group2.totalTrades)],
                  ["Net P&L", formatSignedPnl(comparison.group1.netPnl, currency), formatSignedPnl(comparison.group2.netPnl, currency)],
                  ["Win Rate", formatPercent(comparison.group1.winRate), formatPercent(comparison.group2.winRate)],
                  ["Profit Factor", formatProfitFactor(comparison.group1.profitFactor), formatProfitFactor(comparison.group2.profitFactor)],
                  ["Expectancy", formatSignedPnl(comparison.group1.expectancy, currency), formatSignedPnl(comparison.group2.expectancy, currency)],
                  ["Avg Realized R", formatRMultiple(comparison.group1.avgRealizedR), formatRMultiple(comparison.group2.avgRealizedR)],
                ].map(([label, v1, v2]) => (
                  <tr key={label}><td className="p-3 font-sans font-medium">{label}</td><td className="p-3 text-right">{v1}</td><td className="p-3 text-right">{v2}</td></tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {/* 5B. MONTE CARLO 100-TRADE SIMULATOR */}
      {tab === "monte_carlo" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricCell label="Conservative (P10)" value={formatCurrency(monteCarlo.p10EndingEquity, currency)} cls={getPnlColorClass(monteCarlo.p10EndingEquity - monteCarlo.startingBalance)} />
            <MetricCell label="Median (P50)" value={formatCurrency(monteCarlo.p50EndingEquity, currency)} cls={getPnlColorClass(monteCarlo.p50EndingEquity - monteCarlo.startingBalance)} />
            <MetricCell label="Optimistic (P90)" value={formatCurrency(monteCarlo.p90EndingEquity, currency)} cls="text-profit" />
            <MetricCell label="Prop 10% DD Risk" value={`${monteCarlo.propBreachPct}%`} cls={monteCarlo.propBreachPct > 20 ? "text-loss" : "text-profit"} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                100-Trade Monte Carlo Expectancy Fan ({monteCarlo.simulations} runs)
              </CardTitle>
              <CardDescription>
                Bootstrapped from {monteCarlo.sampleSize} closed trade outcome(s) · Profitable runs: {monteCarlo.profitableRunPct}% · Median Max DD: {monteCarlo.medianMaxDrawdownPct}%
              </CardDescription>
            </CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monteCarlo.samplePaths}>
                  <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="step" stroke="#8D98AF" fontSize={11} />
                  <YAxis stroke="#8D98AF" fontSize={11} width={70} />
                  <Tooltip contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                  <Line type="monotone" dataKey="p90" name="P90 Optimistic" stroke="#22C58B" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="p50" name="P50 Median" stroke="#4F8CFF" strokeWidth={2.5} dot={false} />
                  <Line type="monotone" dataKey="p10" name="P10 Conservative" stroke="#F0566A" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 6. AI WEEKLY RECAPS */}
      {tab === "recaps" && (
        <div className="space-y-4">
          {reports.length === 0 ? (
            <Card className="p-8 text-center space-y-4">
              <p className="text-sm text-text-secondary">No weekly AI recaps yet. Generate an AI review of your recent closed trades right here.</p>
              <Button size="sm" onClick={generateAiRecap} disabled={generating}>
                <Sparkles className="h-4 w-4" />
                {generating ? "Generating..." : "Generate AI Weekly Recap"}
              </Button>
            </Card>
          ) : (
            reports.map((r) => (
              <Card key={r.id} className="p-5 space-y-2">
                <div className="font-mono text-xs text-accent">Week of {r.week_start}</div>
                <div className="text-sm leading-relaxed">
                  <MarkdownText content={r.summary_md} />
                </div>
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function MetricCell({ label, value, cls }: { label: string; value: string; cls?: string }) {
  return (
    <div className="rounded-lg border border-border bg-bg p-3.5">
      <div className="text-[11px] text-text-secondary">{label}</div>
      <div className={cn("mt-1 font-mono text-base font-semibold tabular-nums", cls)}>{value}</div>
    </div>
  );
}

function CompareFilterBox({
  title,
  value,
  strategies = [],
  onChange,
}: {
  title: string;
  value: CompareFilter;
  strategies?: string[];
  onChange: (v: CompareFilter) => void;
}) {
  return (
    <Card className="p-4 space-y-3">
      <div className="text-sm font-semibold">{title}</div>
      <div className="grid grid-cols-2 gap-3">
        <Input placeholder="Symbol (e.g. EURUSD)" value={value.symbol} onChange={(e) => onChange({ ...value, symbol: e.target.value })} className="font-mono uppercase text-xs" />
        {strategies.length > 0 ? (
          <select value={value.strategy} onChange={(e) => onChange({ ...value, strategy: e.target.value })} className="h-10 rounded-md border border-border bg-bg px-2.5 py-2 text-xs text-text-primary leading-normal">
            <option value="">All strategies</option>
            {strategies.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        ) : (
          <Input placeholder="Strategy tag" value={value.strategy} onChange={(e) => onChange({ ...value, strategy: e.target.value })} className="text-xs" />
        )}
        <select value={value.side} onChange={(e) => onChange({ ...value, side: e.target.value as CompareFilter["side"] })} className="h-10 rounded-md border border-border bg-bg px-2.5 py-2 text-xs text-text-primary leading-normal">
          <option value="all">All sides</option><option value="long">Long</option><option value="short">Short</option>
        </select>
        <select value={value.outcome} onChange={(e) => onChange({ ...value, outcome: e.target.value as CompareFilter["outcome"] })} className="h-10 rounded-md border border-border bg-bg px-2.5 py-2 text-xs text-text-primary leading-normal">
          <option value="all">All P&amp;L</option><option value="win">Winners</option><option value="loss">Losers</option>
        </select>
        <Input type="date" value={value.startDate} onChange={(e) => onChange({ ...value, startDate: e.target.value })} className="text-xs" />
        <Input type="date" value={value.endDate} onChange={(e) => onChange({ ...value, endDate: e.target.value })} className="text-xs" />
      </div>
    </Card>
  );
}
