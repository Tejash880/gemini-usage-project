"use client";

import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChevronLeft, ChevronRight, ExternalLink, Plus, Trash2 } from "lucide-react";
import type { DashboardMetrics } from "@/lib/metrics";
import { formatCurrency, formatPercent, formatRMultiple, formatSignedPnl, getPnlColorClass } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ArcGauge({ percent, wins, be, losses }: { percent: number; wins: number; be: number; losses: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const dash = (clamped / 100) * 110;
  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 100 58" className="h-12 w-24">
        <path d="M 10 50 A 40 40 0 0 1 90 50" fill="none" stroke="#F0566A" strokeWidth="7" strokeLinecap="round" />
        <path
          d="M 10 50 A 40 40 0 0 1 90 50"
          fill="none"
          stroke="#22C58B"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${dash} 130`}
        />
      </svg>
      <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px]">
        <span className="rounded bg-profit/15 px-1.5 text-profit">{wins}</span>
        <span className="rounded bg-elevated px-1.5 text-text-secondary">{be}</span>
        <span className="rounded bg-loss/15 px-1.5 text-loss">{losses}</span>
      </div>
    </div>
  );
}

export function ProfitFactorRing({ grossProfit, grossLoss }: { grossProfit: number; grossLoss: number }) {
  const total = grossProfit + grossLoss;
  const pct = total > 0 ? (grossProfit / total) * 100 : 0;
  const circ = 2 * Math.PI * 16;
  const greenLen = (pct / 100) * circ;
  return (
    <svg viewBox="0 0 44 44" className="h-11 w-11 -rotate-90">
      <circle cx="22" cy="22" r="16" fill="none" stroke="#F0566A" strokeWidth="5" />
      <circle
        cx="22"
        cy="22"
        r="16"
        fill="none"
        stroke="#22C58B"
        strokeWidth="5"
        strokeDasharray={`${greenLen} ${circ}`}
      />
    </svg>
  );
}

export function EdgeScoreRadarCard({ metrics }: { metrics: DashboardMetrics }) {
  const data = [
    { axis: "Win %", value: metrics.edgeScore.winPct },
    { axis: "Profit factor", value: metrics.edgeScore.profitFactor },
    { axis: "Avg win/loss", value: metrics.edgeScore.avgWinLoss },
    { axis: "Recovery factor", value: metrics.edgeScore.recoveryFactor },
    { axis: "Max drawdown", value: metrics.edgeScore.maxDrawdown },
    { axis: "Consistency", value: metrics.edgeScore.consistency },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edge Score</CardTitle>
        <CardDescription>6-factor composite trading performance radar</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={data}>
              <PolarGrid stroke="#242C3D" />
              <PolarAngleAxis dataKey="axis" tick={{ fill: "#8D98AF", fontSize: 11 }} />
              <Radar dataKey="value" stroke="#7C6CFF" fill="#7C6CFF" fillOpacity={0.35} />
              <Tooltip contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
            </RadarChart>
          </ResponsiveContainer>
        </div>
        <div className="flex items-center gap-4">
          <div>
            <div className="text-[11px] text-text-secondary">Your Edge Score</div>
            <div className="font-mono text-2xl font-semibold tabular-nums">{metrics.edgeScore.overall.toFixed(2)}</div>
          </div>
          <div className="flex-1">
            <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-gradient-to-r from-loss via-warning to-profit">
              <div
                className="absolute top-0 h-full w-1.5 rounded-full bg-white shadow"
                style={{ left: `calc(${Math.min(100, metrics.edgeScore.overall)}% - 3px)` }}
              />
            </div>
            <div className="mt-1 flex justify-between font-mono text-[10px] text-text-secondary">
              <span>0</span><span>20</span><span>40</span><span>60</span><span>80</span><span>100</span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function ProAnalyticsSuite({
  metrics,
  currency,
  startingBalance,
  onSelectDay,
  selectedDay,
}: {
  metrics: DashboardMetrics;
  currency: string;
  startingBalance: number;
  onSelectDay: (day: string | null) => void;
  selectedDay: string | null;
}) {
  const [calMonth, setCalMonth] = useState(() => {
    const last = metrics.dailySeries[metrics.dailySeries.length - 1]?.date;
    return last ? new Date(`${last}T12:00:00Z`) : new Date(Date.UTC(2026, 0, 1));
  });
  useEffect(() => {
    if (metrics.dailySeries.length === 0) {
      setCalMonth(new Date());
    }
  }, [metrics.dailySeries.length]);
  const [links, setLinks] = useState<{ label: string; url: string }[]>([]);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");

  const year = calMonth.getUTCFullYear();
  const month = calMonth.getUTCMonth();
  const firstDayOfWeek = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const dayLookup = new Map(metrics.calendarHeatmap.map((d) => [d.date, d]));

  const totalSides = metrics.longCount + metrics.shortCount;
  const longPct = totalSides > 0 ? (metrics.longCount / totalSides) * 100 : 50;

  return (
    <div className="space-y-6">
      {/* Row 1: Edge Score Radar + Daily Net Cumulative P&L + Net Daily P&L */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <EdgeScoreRadarCard metrics={metrics} />

        <Card>
          <CardHeader>
            <CardTitle>Daily Net Cumulative P&amp;L</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.dailySeries}>
                <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" stroke="#8D98AF" fontSize={10} />
                <YAxis stroke="#8D98AF" fontSize={10} />
                <ReferenceLine y={0} stroke="#8D98AF" strokeDasharray="3 3" />
                <Tooltip contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                <Area type="monotone" dataKey="cumulativePnl" stroke="#22C58B" fill="#22C58B" fillOpacity={0.22} />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Net Daily P&amp;L</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.dailySeries}>
                <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" stroke="#8D98AF" fontSize={10} />
                <YAxis stroke="#8D98AF" fontSize={10} />
                <ReferenceLine y={0} stroke="#8D98AF" />
                <Tooltip contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                <Bar dataKey="dailyPnl" radius={[4, 4, 0, 0]}>
                  {metrics.dailySeries.map((entry, idx) => (
                    <Cell key={idx} fill={entry.dailyPnl >= 0 ? "#22C58B" : "#F0566A"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Rolling Win% / Avg Win / Avg Loss + Trade Time Scatter + Trade Duration Scatter */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Win % · Avg Win · Avg Loss</CardTitle></CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={metrics.rollingStats}>
                <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" stroke="#8D98AF" fontSize={10} />
                <YAxis yAxisId="left" stroke="#8D98AF" fontSize={10} />
                <YAxis yAxisId="right" orientation="right" stroke="#8D98AF" fontSize={10} domain={[0, 100]} />
                <Tooltip contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                <Line yAxisId="left" type="monotone" dataKey="avgWin" stroke="#22C58B" dot={false} strokeWidth={2} />
                <Line yAxisId="left" type="monotone" dataKey="avgLoss" stroke="#4F8CFF" dot={false} strokeWidth={2} />
                <Line yAxisId="right" type="monotone" dataKey="winRatePct" stroke="#F0566A" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Trade Time Performance</CardTitle></CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart>
                <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" />
                <XAxis type="number" dataKey="x" name="Time" unit="m" stroke="#8D98AF" fontSize={10} />
                <YAxis type="number" dataKey="pnl" name="P&L" stroke="#8D98AF" fontSize={10} />
                <ReferenceLine y={0} stroke="#8D98AF" />
                <Tooltip contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                <Scatter data={metrics.timePerformance}>
                  {metrics.timePerformance.map((p, i) => (
                    <Cell key={i} fill={p.pnl >= 0 ? "#22C58B" : "#F0566A"} />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Trade Duration Performance</CardTitle></CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart>
                <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" />
                <XAxis type="number" dataKey="x" name="Duration" unit="m" stroke="#8D98AF" fontSize={10} />
                <YAxis type="number" dataKey="pnl" name="P&L" stroke="#8D98AF" fontSize={10} />
                <ReferenceLine y={0} stroke="#8D98AF" />
                <Tooltip contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                <Scatter data={metrics.durationPerformance}>
                  {metrics.durationPerformance.map((p, i) => (
                    <Cell key={i} fill={p.pnl >= 0 ? "#22C58B" : "#F0566A"} />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Daily & Cumulative Combo + Account Balance + Dedicated Drawdown Underwater Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Daily &amp; Cumulative Net P&amp;L</CardTitle></CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={metrics.dailySeries}>
                <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" stroke="#8D98AF" fontSize={10} />
                <YAxis stroke="#8D98AF" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                <Bar dataKey="dailyPnl" radius={[3, 3, 0, 0]}>
                  {metrics.dailySeries.map((e, i) => <Cell key={i} fill={e.dailyPnl >= 0 ? "#22C58B" : "#F0566A"} />)}
                </Bar>
                <Line type="monotone" dataKey="cumulativePnl" stroke="#7C6CFF" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Account Balance</CardTitle></CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={metrics.dailySeries}>
                <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" stroke="#8D98AF" fontSize={10} />
                <YAxis stroke="#8D98AF" fontSize={10} domain={["auto", "auto"]} />
                <ReferenceLine y={startingBalance} stroke="#F0566A" strokeDasharray="4 4" />
                <Tooltip contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                <Line type="monotone" dataKey="accountBalance" stroke="#7C6CFF" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Drawdown</CardTitle></CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.dailySeries}>
                <CartesianGrid stroke="#242C3D" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" stroke="#8D98AF" fontSize={10} />
                <YAxis stroke="#8D98AF" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: "#1A2030", border: "1px solid #242C3D", borderRadius: 8 }} />
                <Area type="monotone" dataKey="drawdown" stroke="#F0566A" fill="#F0566A" fillOpacity={0.28} />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Row 4: Full Monthly Trading Calendar + Statistics Panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <Button size="icon" variant="ghost" onClick={() => setCalMonth(new Date(Date.UTC(year, month - 1, 1)))}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <CardTitle>{calMonth.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}</CardTitle>
              <Button size="icon" variant="ghost" onClick={() => setCalMonth(new Date(Date.UTC(year, month + 1, 1)))}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            {selectedDay && <Button size="sm" variant="ghost" onClick={() => onSelectDay(null)}>Clear {selectedDay}</Button>}
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-text-secondary mb-2">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d}>{d}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: firstDayOfWeek }).map((_, i) => <div key={`b_${i}`} className="h-16 rounded-md bg-bg/40" />)}
              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const dayNum = idx + 1;
                const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
                const info = dayLookup.get(key);
                const cellClass = !info
                  ? "border-border bg-bg text-text-secondary"
                  : info.pnl > 0
                    ? "border-profit/45 bg-profit/15 text-profit"
                    : info.pnl < 0
                      ? "border-loss/45 bg-loss/15 text-loss"
                      : "border-border bg-elevated text-text-primary";
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => info && onSelectDay(selectedDay === key ? null : key)}
                    className={cn(
                      "flex h-16 flex-col justify-between rounded-md border p-1.5 text-left transition",
                      cellClass,
                      selectedDay === key && "ring-2 ring-accent"
                    )}
                  >
                    <span className="self-end font-mono text-[10px] opacity-80">{dayNum}</span>
                    {info && (
                      <div className="font-mono text-[10px] leading-tight tabular-nums">
                        <div className="font-semibold truncate">{formatSignedPnl(info.pnl, currency)}</div>
                        <div className="opacity-75">{info.trades}t</div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader><CardTitle>Statistics</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div>
              <div className="mb-1 flex justify-between font-mono">
                <span className="text-profit">Long {metrics.longCount}</span>
                <span className="text-loss">Short {metrics.shortCount}</span>
              </div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-loss">
                <div className="bg-profit" style={{ width: `${longPct}%` }} />
              </div>
            </div>
            <div className="divide-y divide-border">
              <StatLine label="Day win %" value={formatPercent(metrics.dayWinRate)} />
              <StatLine label="Avg realized R-multiple" value={formatRMultiple(metrics.avgRealizedR)} />
              <StatLine label="Avg hold time" value={metrics.avgHoldTimeMins !== null ? `${Math.round(metrics.avgHoldTimeMins)}m` : "—"} />
              <StatLine label="Avg drawdown" value={formatCurrency(metrics.avgDrawdown, currency)} />
              <StatLine label="Recovery factor" value={metrics.recoveryFactor === null ? "—" : !Number.isFinite(metrics.recoveryFactor) ? "∞" : metrics.recoveryFactor.toFixed(2)} />
              <StatLine label="Max consecutive winning days" value={String(metrics.maxConsecutiveWinningDays)} />
              <StatLine label="Max consecutive losing days" value={String(metrics.maxConsecutiveLosingDays)} />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 5: Yearly Calendar (Jan-Dec + Total) */}
      <Card>
        <CardHeader><CardTitle>Yearly Calendar</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-center font-mono text-xs tabular-nums">
            <thead className="text-[11px] text-text-secondary">
              <tr>
                <th className="p-2">Year</th>
                {["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Total"].map((m) => (
                  <th key={m} className="p-2">{m}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {metrics.yearlyCalendar.map((row) => (
                <tr key={row.year}>
                  <td className="p-2 font-semibold text-text-primary">{row.year}</td>
                  {row.months.map((m) => (
                    <td key={m.label} className="p-1">
                      <div className={cn(
                        "rounded border p-2",
                        m.trades === 0 ? "border-border bg-bg text-text-secondary" : m.pnl >= 0 ? "border-profit/40 bg-profit/15 text-profit" : "border-loss/40 bg-loss/15 text-loss"
                      )}>
                        <div>{m.trades === 0 ? "--" : formatSignedPnl(m.pnl, currency)}</div>
                        {m.trades > 0 && <div className="text-[10px] opacity-80">{m.trades}t</div>}
                      </div>
                    </td>
                  ))}
                  <td className="p-1">
                    <div className={cn("rounded border border-border bg-elevated p-2 font-semibold", getPnlColorClass(row.totalPnl))}>
                      <div>{formatSignedPnl(row.totalPnl, currency)}</div>
                      <div className="text-[10px] text-text-secondary">{row.totalTrades}t</div>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Row 6: External Links Widget */}
      <Card>
        <CardHeader><CardTitle>External Links</CardTitle><CardDescription>Quick bookmarks to TradingView, ForexFactory, or your prop firm dashboard</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Input placeholder="Label (e.g. ForexFactory)" value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} className="max-w-xs" />
            <Input placeholder="https://..." value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} className="max-w-sm" />
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (!linkLabel.trim() || !linkUrl.startsWith("https://")) return;
                setLinks((prev) => [...prev, { label: linkLabel.trim(), url: linkUrl.trim() }]);
                setLinkLabel("");
                setLinkUrl("");
              }}
            >
              <Plus className="h-4 w-4" /> Add Link
            </Button>
          </div>
          {links.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {links.map((l, idx) => (
                <div key={idx} className="inline-flex items-center gap-2 rounded-md border border-border bg-bg px-3 py-1.5 text-xs">
                  <a href={l.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                    {l.label} <ExternalLink className="h-3 w-3" />
                  </a>
                  <button type="button" onClick={() => setLinks((prev) => prev.filter((_, i) => i !== idx))} className="text-text-secondary hover:text-loss">
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className="text-text-secondary">{label}</span>
      <span className="font-mono font-medium text-text-primary tabular-nums">{value}</span>
    </div>
  );
}
