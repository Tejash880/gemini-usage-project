"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Lock, Plus, ShieldAlert, Upload } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { computeDashboardMetrics, getZonedParts, type BreakdownBucket } from "@/lib/metrics";
import { ProAnalyticsSuite } from "@/components/charts/pro-analytics-widgets";
import { PropChallengeCard } from "@/components/dashboard/prop-challenge-card";
import { EconomicCalendar } from "@/components/dashboard/economic-calendar";
import { WidgetErrorBoundary } from "@/components/ui/error-boundary";
import {
  formatCurrency,
  formatDateDisplay,
  formatPercent,
  formatProfitFactor,
  formatRMultiple,
  formatSignedPnl,
  getPnlColorClass,
} from "@/lib/utils/format";
import { PLAN_LIMITS } from "@/lib/plans/limits";
import { en } from "@/lib/i18n/en";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { PlanType, Tag, Trade } from "@/types/database";

export interface ConnectionFilterItem {
  id: string;
  label: string;
  firm_name: string;
  account_login: string;
  platform: string;
}

interface DashboardClientProps {
  trades: Trade[];
  tags: Tag[];
  connections?: ConnectionFilterItem[];
  startingBalance: number;
  currency: string;
  timezone: string;
  plan: PlanType;
}

type DateRangeKey = "7D" | "30D" | "90D" | "YTD" | "ALL" | "CUSTOM";
type BreakdownTab = "weekday" | "hour" | "session" | "duration" | "market" | "symbol" | "strategy" | "emotion";
type DashboardDeckTab = "analytics" | "challenge" | "calendar";

export function DashboardClient({
  trades,
  tags,
  connections = [],
  startingBalance,
  currency,
  timezone,
  plan,
}: DashboardClientProps) {
  const [range, setRange] = useState<DateRangeKey>("ALL");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [accountId, setAccountId] = useState("all");
  const [market, setMarket] = useState("all");
  const [symbol, setSymbol] = useState("");
  const [strategyTagId, setStrategyTagId] = useState("all");
  const [showDrawdown, setShowDrawdown] = useState(false);
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>("weekday");
  const [deckTab, setDeckTab] = useState<DashboardDeckTab>("analytics");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const strategyTags = tags.filter((t) => t.kind === "strategy");
  const fullBreakdowns = PLAN_LIMITS[plan].fullDashboardBreakdowns;

  const filteredTrades = useMemo(() => {
    const now = new Date();
    let fromDate: Date | null = null;
    let toDate: Date | null = null;

    if (range === "7D") fromDate = new Date(now.getTime() - 7 * 86400_000);
    if (range === "30D") fromDate = new Date(now.getTime() - 30 * 86400_000);
    if (range === "90D") fromDate = new Date(now.getTime() - 90 * 86400_000);
    if (range === "YTD") fromDate = new Date(now.getFullYear(), 0, 1);
    if (range === "CUSTOM") {
      if (customFrom) fromDate = new Date(customFrom);
      if (customTo) toDate = new Date(`${customTo}T23:59:59.999Z`);
    }

    return trades.filter((t) => {
      const ts = new Date(t.closed_at ?? t.opened_at);
      if (fromDate && ts < fromDate) return false;
      if (toDate && ts > toDate) return false;
      if (accountId === "manual" && t.connection_id) return false;
      if (accountId !== "all" && accountId !== "manual" && t.connection_id !== accountId) return false;
      if (market !== "all" && t.market !== market) return false;
      if (symbol && !t.symbol.toLowerCase().includes(symbol.toLowerCase())) return false;
      if (strategyTagId !== "all" && !(t.tags ?? []).some((tg) => tg.id === strategyTagId)) return false;
      return true;
    });
  }, [trades, range, customFrom, customTo, accountId, market, symbol, strategyTagId]);

  const metrics = useMemo(
    () => computeDashboardMetrics(filteredTrades, { startingBalance, timezone }),
    [filteredTrades, startingBalance, timezone]
  );

  const recentTrades = useMemo(() => {
    const base = selectedDay
      ? filteredTrades.filter((t) => getZonedParts(t.closed_at ?? t.opened_at, timezone).dateKey === selectedDay)
      : filteredTrades;
    return [...base]
      .sort((a, b) => new Date(b.closed_at ?? b.opened_at).getTime() - new Date(a.closed_at ?? a.opened_at).getTime())
      .slice(0, 10);
  }, [filteredTrades, selectedDay, timezone]);

  const activeBreakdown: BreakdownBucket[] = useMemo(() => {
    switch (breakdownTab) {
      case "weekday": return metrics.byWeekday;
      case "hour": return metrics.byHour;
      case "session": return metrics.bySession;
      case "duration": return metrics.byDuration;
      case "market": return metrics.byMarket;
      case "symbol": return [...metrics.topSymbols, ...metrics.bottomSymbols.filter((b) => !metrics.topSymbols.some((t) => t.label === b.label))];
      case "strategy": return metrics.byStrategy;
      case "emotion": return metrics.byEmotion;
    }
  }, [breakdownTab, metrics]);

  if (trades.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">{en.dashboard.title}</h1>
        <Card className="p-8 text-center">
          <CardTitle>{en.dashboard.emptyTitle}</CardTitle>
          <CardDescription className="mx-auto mt-2 max-w-md">{en.dashboard.emptyBody}</CardDescription>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button asChild><Link href="/trades/new"><Plus className="h-4 w-4" />{en.dashboard.addFirstTrade}</Link></Button>
            <Button asChild variant="secondary"><Link href="/import"><Upload className="h-4 w-4" />{en.dashboard.importCsv}</Link></Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <h1 className="text-2xl font-semibold tracking-tight">{en.dashboard.title}</h1>
        <div className="flex flex-wrap items-center gap-1.5">
          {(["7D", "30D", "90D", "YTD", "ALL", "CUSTOM"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setRange(k)}
              className={cn(
                "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                range === k ? "border-accent bg-accent/15 text-accent" : "border-border bg-surface text-text-secondary hover:text-text-primary"
              )}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="p-3">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {range === "CUSTOM" && (
            <>
              <Input type="date" aria-label="From date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              <Input type="date" aria-label="To date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </>
          )}
          <select aria-label="Account filter" value={accountId} onChange={(e) => setAccountId(e.target.value)} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
            <option value="all">All accounts</option>
            <option value="manual">Manual / CSV only</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>{c.label} ({c.platform.toUpperCase()})</option>
            ))}
          </select>
          <select aria-label="Market filter" value={market} onChange={(e) => setMarket(e.target.value)} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
            <option value="all">All markets</option>
            <option value="stocks">Stocks</option>
            <option value="forex">Forex</option>
            <option value="crypto">Crypto</option>
            <option value="futures">Futures</option>
            <option value="options">Options</option>
            <option value="other">Other</option>
          </select>
          <Input aria-label="Symbol filter" placeholder="Filter symbol..." value={symbol} onChange={(e) => setSymbol(e.target.value)} className="font-mono uppercase" />
          <select aria-label="Strategy filter" value={strategyTagId} onChange={(e) => setStrategyTagId(e.target.value)} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
            <option value="all">All strategies</option>
            {strategyTags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
      </Card>

      {(metrics.currentLossStreak >= 2 || (startingBalance > 0 && metrics.todayPnl <= -startingBalance * 0.03)) && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-loss/40 bg-loss/10 px-4 py-2.5 text-xs text-loss">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>
            <strong>Risk &amp; Tilt Guard:</strong>{" "}
            {metrics.currentLossStreak >= 2 ? `${metrics.currentLossStreak} consecutive losses in filtered history. ` : ""}
            {startingBalance > 0 && metrics.todayPnl <= -startingBalance * 0.03
              ? `Today's P&L (${formatSignedPnl(metrics.todayPnl, currency)}) exceeds -3% daily risk guideline.`
              : "Review your playbook rules before taking another setup."}
          </span>
        </div>
      )}

      {/* 1. KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-7">
        <KpiCard label="Net P&L" value={formatSignedPnl(metrics.netPnl, currency)} valueClass={getPnlColorClass(metrics.netPnl)} />
        <KpiCard label="Win Rate" value={formatPercent(metrics.winRate)} sub={`${metrics.wins}W / ${metrics.losses}L (${metrics.breakeven} BE)`} />
        <KpiCard label="Profit Factor" value={formatProfitFactor(metrics.profitFactor)} />
        <KpiCard label="Avg Win / Loss" value={`${formatCurrency(metrics.avgWin, currency)} / ${formatCurrency(metrics.avgLoss, currency)}`} compactValue />
        <KpiCard label="Expectancy" value={formatSignedPnl(metrics.expectancy, currency)} valueClass={getPnlColorClass(metrics.expectancy)} />
        <KpiCard label="Total Trades" value={String(metrics.totalTrades)} />
        <KpiCard label="Avg R-Multiple" value={formatRMultiple(metrics.avgRealizedR)} valueClass={getPnlColorClass(metrics.avgRealizedR)} />
      </div>

      {/* 2. Equity Curve */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Equity Curve</CardTitle>
            <CardDescription>Cumulative closed P&L from starting balance ({formatCurrency(startingBalance, currency)})</CardDescription>
          </div>
          <Button size="sm" variant={showDrawdown ? "primary" : "secondary"} onClick={() => setShowDrawdown((v) => !v)}>
            {showDrawdown ? "Hide Drawdown" : "Show Drawdown"}
          </Button>
        </CardHeader>
        <CardContent className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={metrics.equityCurve}>
              <defs>
                <linearGradient id="equityGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#4F8CFF" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#4F8CFF" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="date" stroke="#8D98AF" fontSize={11} tickLine={false} />
              <YAxis yAxisId="equity" stroke="#8D98AF" fontSize={11} tickLine={false} width={65} padding={{ top: 14, bottom: 4 }} />
              {showDrawdown && (
                <YAxis yAxisId="dd" orientation="right" stroke="#F0566A" fontSize={11} tickLine={false} width={55} padding={{ top: 14, bottom: 4 }} />
              )}
              <Tooltip
                contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8, color: "#E6EAF2" }}
              />
              <Area yAxisId="equity" type="monotone" dataKey="equity" stroke="#4F8CFF" strokeWidth={2} fill="url(#equityGrad)" />
              {showDrawdown && (
                <Area yAxisId="dd" type="monotone" dataKey="drawdown" stroke="#F0566A" strokeWidth={1.5} fill="#F0566A" fillOpacity={0.18} />
              )}
            </AreaChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Compact Feature Deck Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
        {([
          ["analytics", "Breakdowns & Heatmap"],
          ["challenge", "Prop-Firm Challenge Tracker"],
          ["calendar", "Economic News Calendar"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setDeckTab(key)}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
              deckTab === key
                ? "bg-accent text-white"
                : "bg-surface text-text-secondary hover:text-text-primary"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {deckTab === "challenge" && (
        <WidgetErrorBoundary label="Prop-Firm Challenge Tracker">
          <PropChallengeCard
            accountKey={accountId}
            defaultBalance={startingBalance}
            metrics={metrics}
            currency={currency}
          />
        </WidgetErrorBoundary>
      )}

      {deckTab === "calendar" && (
        <WidgetErrorBoundary label="Economic News Calendar">
          <EconomicCalendar timezone={timezone} />
        </WidgetErrorBoundary>
      )}

      {/* Pro-gated Advanced Analytics */}
      {deckTab === "analytics" && !fullBreakdowns ? (
        <Card className="border-accent/30 bg-elevated/40 p-6 text-center">
          <Lock className="mx-auto mb-2 h-6 w-6 text-accent" />
          <CardTitle>Unlock Calendar Heatmap, Drawdowns & Tag Breakdowns</CardTitle>
          <CardDescription className="mx-auto mt-1 max-w-md">
            Upgrade to Pro to view daily P&L heatmaps, weekday/hour/strategy/emotion breakdowns, and R-multiple distributions.
          </CardDescription>
          <Button asChild className="mt-4"><Link href="/settings">Upgrade to Pro</Link></Button>
        </Card>
      ) : deckTab === "analytics" ? (
        <>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* 3. Calendar Heatmap */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Daily P&L Heatmap</CardTitle>
                  <CardDescription>Click any day to filter recent trades</CardDescription>
                </div>
                {selectedDay && (
                  <Button size="sm" variant="ghost" onClick={() => setSelectedDay(null)}>Clear {selectedDay}</Button>
                )}
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-7 gap-1.5">
                  {metrics.calendarHeatmap.slice(-35).map((cell) => {
                    const bg =
                      cell.pnl > 0
                        ? "bg-profit/30 border-profit/40 text-profit"
                        : cell.pnl < 0
                          ? "bg-loss/30 border-loss/40 text-loss"
                          : "bg-elevated border-border text-text-secondary";
                    return (
                      <button
                        key={cell.date}
                        type="button"
                        onClick={() => setSelectedDay(cell.date === selectedDay ? null : cell.date)}
                        title={`${cell.date}: ${formatSignedPnl(cell.pnl, currency)} (${cell.trades} trades)`}
                        className={cn(
                          "flex flex-col items-center justify-center rounded border p-1.5 font-mono text-[10px] tabular-nums transition-transform hover:scale-105",
                          bg,
                          selectedDay === cell.date && "ring-2 ring-accent"
                        )}
                      >
                        <span>{cell.date.slice(5)}</span>
                        <span className="truncate font-semibold">{cell.trades}t</span>
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            {/* 4. Risk/Reward & Drawdown Panel */}
            <Card>
              <CardHeader>
                <CardTitle>Risk, Reward & Drawdown</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 text-sm">
                <StatRow label="Avg Planned R:R" value={metrics.avgPlannedRR ? `${metrics.avgPlannedRR}:1` : "—"} />
                <StatRow label="Avg Realized R" value={formatRMultiple(metrics.avgRealizedR)} />
                <StatRow label="Max Drawdown" value={`${formatCurrency(metrics.maxDrawdown, currency)} (${formatPercent(metrics.maxDrawdownPct)})`} />
                <StatRow label="Current Drawdown" value={formatCurrency(metrics.currentDrawdown, currency)} />
                <StatRow label="Largest Win" value={formatSignedPnl(metrics.largestWin, currency)} valueClass="text-profit" />
                <StatRow label="Largest Loss" value={formatSignedPnl(metrics.largestLoss, currency)} valueClass="text-loss" />
                <StatRow label="Longest Win Streak" value={`${metrics.longestWinStreak}`} />
                <StatRow label="Longest Loss Streak" value={`${metrics.longestLossStreak}`} />
              </CardContent>
            </Card>
          </div>

          {/* 5. Breakdowns & 6. R-Multiple Histogram */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Performance Breakdowns</CardTitle>
                <div className="flex flex-wrap gap-1.5 pt-2">
                  {(["weekday", "hour", "session", "duration", "market", "symbol", "strategy", "emotion"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setBreakdownTab(tab)}
                      className={cn(
                        "rounded border px-2.5 py-1 text-xs capitalize",
                        breakdownTab === tab ? "border-accent bg-accent/15 text-accent" : "border-border bg-bg text-text-secondary"
                      )}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={activeBreakdown}>
                    <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" stroke="#8D98AF" fontSize={11} />
                    <YAxis stroke="#8D98AF" fontSize={11} />
                    <Tooltip cursor={{ fill: "rgba(79, 140, 255, 0.08)" }} contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                    <Bar dataKey="netPnl" radius={[4, 4, 0, 0]}>
                      {activeBreakdown.map((entry, idx) => (
                        <Cell key={idx} fill={entry.netPnl >= 0 ? "#22C58B" : "#F0566A"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>R-Multiple Distribution</CardTitle>
                <CardDescription>Histogram of realized R across trades with stop losses</CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.rDistribution}>
                    <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="bucket" stroke="#8D98AF" fontSize={11} />
                    <YAxis stroke="#8D98AF" fontSize={11} allowDecimals={false} />
                    <Tooltip cursor={{ fill: "rgba(79, 140, 255, 0.08)" }} contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                    <Bar dataKey="count" fill="#4F8CFF" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}

      {/* TradeZella-style Pro Analytics Suite (Edge Score Radar, Daily/Cumulative, Rolling Stats, Time/Duration Scatter, Underwater Drawdown, Monthly & Yearly Calendars, Statistics, External Links) */}
      <WidgetErrorBoundary label="Pro Analytics Suite">
        <ProAnalyticsSuite metrics={metrics} currency={currency} startingBalance={startingBalance} onSelectDay={setSelectedDay} selectedDay={selectedDay} />
      </WidgetErrorBoundary>

      {/* 7. Recent Trades */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Recent Trades {selectedDay ? `(${selectedDay})` : ""}</CardTitle>
          <Button asChild variant="ghost" size="sm"><Link href="/trades">View all</Link></Button>
        </CardHeader>
        <CardContent className="divide-y divide-border">
          {recentTrades.map((t) => (
            <Link
              key={t.id}
              href={`/trades/${t.id}`}
              className="flex items-center justify-between py-2.5 text-sm transition-colors hover:bg-elevated/40 px-2 rounded"
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono font-semibold">{t.symbol}</span>
                <span className={cn("rounded px-1.5 py-0.5 text-[10px] uppercase", t.side === "long" ? "bg-profit/15 text-profit" : "bg-loss/15 text-loss")}>
                  {t.side}
                </span>
                <span className="text-xs text-text-secondary">{formatDateDisplay(t.closed_at ?? t.opened_at, timezone)}</span>
              </div>
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <span className={cn("font-medium", getPnlColorClass(t.pnl))}>{formatSignedPnl(t.pnl, currency)}</span>
                <span className="text-xs text-text-secondary">{formatRMultiple(t.r_multiple)}</span>
              </div>
            </Link>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  valueClass,
  compactValue,
}: {
  label: string;
  value: string;
  sub?: string;
  valueClass?: string;
  compactValue?: boolean;
}) {
  return (
    <Card className="p-4">
      <div className="text-xs text-text-secondary">{label}</div>
      <div className={cn("mt-1 font-mono font-semibold tabular-nums", compactValue ? "text-sm leading-snug" : "text-lg", valueClass)}>
        {value}
      </div>
      {sub && <div className="mt-0.5 text-[11px] text-text-secondary">{sub}</div>}
    </Card>
  );
}

function StatRow({ label, value, valueClass }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="rounded-md border border-border bg-bg p-3">
      <div className="text-xs text-text-secondary">{label}</div>
      <div className={cn("mt-1 font-mono font-semibold tabular-nums", valueClass)}>{value}</div>
    </div>
  );
}
