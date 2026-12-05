import type { Trade } from "@/types/database";
import { normalizeTimeZone } from "@/lib/utils/format";
import {
  calculateGrossPnl,
  calculateNetPnl,
  calculatePlannedRR,
  calculateRiskPerTrade,
  calculateRMultiple,
} from "@/lib/metrics/trade-math";

export interface EquityPoint {
  date: string;
  timestamp: string;
  equity: number;
  pnl: number;
  drawdown: number;
  drawdownPct: number;
}

export interface DailySeriesPoint {
  date: string;
  dailyPnl: number;
  cumulativePnl: number;
  accountBalance: number;
  drawdown: number;
  trades: number;
}

export interface RollingStatPoint {
  date: string;
  winRatePct: number;
  avgWin: number;
  avgLoss: number;
}

export interface ScatterPoint {
  x: number;
  label: string;
  pnl: number;
  symbol: string;
}

export interface YearlyCalendarRow {
  year: number;
  months: Array<{ monthIndex: number; label: string; pnl: number; trades: number }>;
  totalPnl: number;
  totalTrades: number;
}

export interface EdgeScoreBreakdown {
  overall: number; // 0 - 100
  winPct: number;
  profitFactor: number;
  avgWinLoss: number;
  recoveryFactor: number;
  maxDrawdown: number;
  consistency: number;
}

export interface BreakdownBucket {
  label: string;
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number | null;
  netPnl: number;
  expectancy: number;
}

export interface DailyHeatmapCell {
  date: string;
  pnl: number;
  trades: number;
}

export interface RDistributionBucket {
  bucket: string;
  count: number;
}

export interface DashboardMetrics {
  totalTrades: number;
  wins: number;
  losses: number;
  breakeven: number;
  longCount: number;
  shortCount: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  winRate: number | null;
  dayWinRate: number | null;
  winningDays: number;
  losingDays: number;
  breakevenDays: number;
  maxConsecutiveWinningDays: number;
  maxConsecutiveLosingDays: number;
  profitFactor: number | null;
  recoveryFactor: number | null;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  avgRealizedR: number | null;
  avgPlannedRR: number | null;
  avgHoldTimeMins: number | null;
  maxDrawdown: number;
  avgDrawdown: number;
  maxDrawdownPct: number;
  currentDrawdown: number;
  largestWin: number;
  largestLoss: number;
  longestWinStreak: number;
  longestLossStreak: number;
  currentLossStreak: number;
  todayPnl: number;
  todayTradesCount: number;
  afterLossWinRate: number | null;
  afterLossTrades: number;
  edgeScore: EdgeScoreBreakdown;
  equityCurve: EquityPoint[];
  dailySeries: DailySeriesPoint[];
  rollingStats: RollingStatPoint[];
  timePerformance: ScatterPoint[];
  durationPerformance: ScatterPoint[];
  calendarHeatmap: DailyHeatmapCell[];
  yearlyCalendar: YearlyCalendarRow[];
  byWeekday: BreakdownBucket[];
  byHour: BreakdownBucket[];
  bySession: BreakdownBucket[];
  byDuration: BreakdownBucket[];
  byMarket: BreakdownBucket[];
  topSymbols: BreakdownBucket[];
  bottomSymbols: BreakdownBucket[];
  byStrategy: BreakdownBucket[];
  byEmotion: BreakdownBucket[];
  byMistake: BreakdownBucket[];
  rDistribution: RDistributionBucket[];
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const safeTz = normalizeTimeZone(timeZone);
  let fmt = dtfCache.get(safeTz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    dtfCache.set(safeTz, fmt);
  }
  return fmt;
}

export function getZonedParts(iso: string, timeZone: string): {
  dateKey: string;
  weekday: string;
  hour: number;
  minute: number;
  year: number;
  monthIndex: number;
} {
  const date = new Date(iso);
  const parts = getFormatter(timeZone).formatToParts(date);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  const yearStr = map.get("year") ?? "1970";
  const monthStr = map.get("month") ?? "01";
  const dayStr = map.get("day") ?? "01";
  const weekday = map.get("weekday") ?? "Mon";
  const rawHour = Number(map.get("hour") ?? "0");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.get("minute") ?? "0");

  return {
    dateKey: `${yearStr}-${monthStr}-${dayStr}`,
    weekday,
    hour,
    minute,
    year: Number(yearStr),
    monthIndex: Number(monthStr) - 1,
  };
}

function getTradeNetPnl(trade: Trade): number {
  if (trade.pnl !== null && trade.pnl !== undefined) return Number(trade.pnl);
  if (trade.exit_price !== null && trade.exit_price !== undefined) {
    return calculateNetPnl(
      calculateGrossPnl({
        symbol: trade.symbol,
        market: trade.market,
        side: trade.side,
        entryPrice: Number(trade.entry_price),
        exitPrice: Number(trade.exit_price),
        quantity: Number(trade.quantity),
      }),
      Number(trade.fees ?? 0)
    );
  }
  return 0;
}

function getTradeR(trade: Trade, netPnl: number): number | null {
  if (trade.r_multiple !== null && trade.r_multiple !== undefined) return Number(trade.r_multiple);
  const risk = calculateRiskPerTrade({
    symbol: trade.symbol,
    market: trade.market,
    entryPrice: Number(trade.entry_price),
    stopLoss: trade.stop_loss !== null ? Number(trade.stop_loss) : null,
    quantity: Number(trade.quantity),
  });
  return calculateRMultiple(netPnl, risk);
}

function buildBreakdown(entries: Map<string, number[]>): BreakdownBucket[] {
  const result: BreakdownBucket[] = [];
  for (const [label, pnls] of entries.entries()) {
    let wins = 0;
    let losses = 0;
    let breakeven = 0;
    let winSum = 0;
    let lossSum = 0;
    let netPnl = 0;

    for (const p of pnls) {
      netPnl += p;
      if (p > 0) { wins += 1; winSum += p; }
      else if (p < 0) { losses += 1; lossSum += Math.abs(p); }
      else { breakeven += 1; }
    }

    const decisive = wins + losses;
    const winRate = decisive > 0 ? wins / decisive : null;
    const lossRate = decisive > 0 ? losses / decisive : 0;
    const avgWin = wins > 0 ? winSum / wins : 0;
    const avgLoss = losses > 0 ? lossSum / losses : 0;
    const expectancy = winRate !== null ? winRate * avgWin - lossRate * avgLoss : 0;

    result.push({
      label,
      trades: pnls.length,
      wins,
      losses,
      breakeven,
      winRate,
      netPnl: Number(netPnl.toFixed(2)),
      expectancy: Number(expectancy.toFixed(2)),
    });
  }
  return result;
}

function clamp100(v: number): number {
  return Number(Math.max(0, Math.min(100, v)).toFixed(2));
}

function formatDurationShort(mins: number): string {
  if (mins < 60) return `${Math.round(mins)}m`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return `${h}h ${m}m`;
}

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SESSION_ORDER = ["Asian", "London", "New York", "After Hours"] as const;
const DURATION_ORDER = ["Scalp (<15m)", "Intraday (15m-4h)", "Swing (>4h)"] as const;

export function getTradingSession(iso: string): (typeof SESSION_ORDER)[number] {
  const hour = new Date(iso).getUTCHours();
  if (hour < 8) return "Asian";
  if (hour < 13) return "London";
  if (hour < 21) return "New York";
  return "After Hours";
}

export function getDurationCategory(mins: number): (typeof DURATION_ORDER)[number] {
  if (mins < 15) return "Scalp (<15m)";
  if (mins <= 240) return "Intraday (15m-4h)";
  return "Swing (>4h)";
}

export function computeDashboardMetrics(
  trades: Trade[],
  options: { startingBalance?: number; timezone?: string } = {}
): DashboardMetrics {
  const startingBalance = Number(options.startingBalance ?? 0);
  const timezone = options.timezone || "UTC";

  const closedTrades = trades
    .filter((t) => t.status === "closed")
    .sort((a, b) => new Date(a.closed_at ?? a.opened_at).getTime() - new Date(b.closed_at ?? b.opened_at).getTime());

  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let longCount = 0;
  let shortCount = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let largestWin = 0;
  let largestLoss = 0;

  let curWinStreak = 0;
  let curLossStreak = 0;
  let longestWinStreak = 0;
  let longestLossStreak = 0;

  let prevWasLoss = false;
  let afterLossWins = 0;
  let afterLossDecisive = 0;
  let afterLossTrades = 0;

  const rValues: number[] = [];
  const plannedRRs: number[] = [];
  const holdMinsList: number[] = [];
  const drawdownSamples: number[] = [];

  let runningEquity = startingBalance;
  let peakEquity = startingBalance;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;

  const equityCurve: EquityPoint[] = [];
  const rollingStats: RollingStatPoint[] = [];
  const timePerformance: ScatterPoint[] = [];
  const durationPerformance: ScatterPoint[] = [];

  const dayMap = new Map<string, { pnl: number; trades: number }>();
  const yearMonthMap = new Map<number, Map<number, { pnl: number; trades: number }>>();
  const weekdayMap = new Map<string, number[]>();
  const hourMap = new Map<string, number[]>();
  const sessionMap = new Map<string, number[]>();
  const durationMap = new Map<string, number[]>();
  const marketMap = new Map<string, number[]>();
  const symbolMap = new Map<string, number[]>();
  const strategyMap = new Map<string, number[]>();
  const emotionMap = new Map<string, number[]>();
  const mistakeMap = new Map<string, number[]>();

  const rBuckets: Record<string, number> = {
    "<-2R": 0, "-2R to -1R": 0, "-1R to 0R": 0, "0R to 1R": 0, "1R to 2R": 0, "2R to 3R": 0, ">3R": 0,
  };

  const pushMap = (m: Map<string, number[]>, key: string, val: number) => {
    const arr = m.get(key) ?? [];
    arr.push(val);
    m.set(key, arr);
  };

  for (const trade of closedTrades) {
    const pnl = getTradeNetPnl(trade);
    const r = getTradeR(trade, pnl);
    if (trade.side === "long") longCount += 1;
    else shortCount += 1;

    const openMs = new Date(trade.opened_at).getTime();
    const closeMs = new Date(trade.closed_at ?? trade.opened_at).getTime();
    const holdMins = Math.max(0, (closeMs - openMs) / 60_000);
    if (closeMs > openMs) holdMinsList.push(holdMins);

    const planned = calculatePlannedRR({
      entryPrice: Number(trade.entry_price),
      stopLoss: trade.stop_loss !== null ? Number(trade.stop_loss) : null,
      takeProfit: trade.take_profit !== null ? Number(trade.take_profit) : null,
    });
    if (planned !== null) plannedRRs.push(planned);

    if (r !== null) {
      rValues.push(r);
      if (r < -2) rBuckets["<-2R"] = (rBuckets["<-2R"] ?? 0) + 1;
      else if (r < -1) rBuckets["-2R to -1R"] = (rBuckets["-2R to -1R"] ?? 0) + 1;
      else if (r < 0) rBuckets["-1R to 0R"] = (rBuckets["-1R to 0R"] ?? 0) + 1;
      else if (r < 1) rBuckets["0R to 1R"] = (rBuckets["0R to 1R"] ?? 0) + 1;
      else if (r < 2) rBuckets["1R to 2R"] = (rBuckets["1R to 2R"] ?? 0) + 1;
      else if (r < 3) rBuckets["2R to 3R"] = (rBuckets["2R to 3R"] ?? 0) + 1;
      else rBuckets[">3R"] = (rBuckets[">3R"] ?? 0) + 1;
    }

    if (prevWasLoss) {
      afterLossTrades += 1;
      if (pnl > 0) { afterLossWins += 1; afterLossDecisive += 1; }
      else if (pnl < 0) { afterLossDecisive += 1; }
    }

    if (pnl > 0) {
      wins += 1;
      grossProfit += pnl;
      if (pnl > largestWin) largestWin = pnl;
      curWinStreak += 1;
      curLossStreak = 0;
      if (curWinStreak > longestWinStreak) longestWinStreak = curWinStreak;
      prevWasLoss = false;
    } else if (pnl < 0) {
      losses += 1;
      grossLoss += Math.abs(pnl);
      if (pnl < largestLoss) largestLoss = pnl;
      curLossStreak += 1;
      curWinStreak = 0;
      if (curLossStreak > longestLossStreak) longestLossStreak = curLossStreak;
      prevWasLoss = true;
    } else {
      breakeven += 1;
      curWinStreak = 0;
      curLossStreak = 0;
      prevWasLoss = false;
    }

    runningEquity = Number((runningEquity + pnl).toFixed(2));
    if (runningEquity > peakEquity) peakEquity = runningEquity;
    const drawdown = Number((peakEquity - runningEquity).toFixed(2));
    if (drawdown > 0) drawdownSamples.push(drawdown);
    const drawdownPct = peakEquity > 0 ? drawdown / peakEquity : 0;
    if (drawdown > maxDrawdown) maxDrawdown = drawdown;
    if (drawdownPct > maxDrawdownPct) maxDrawdownPct = drawdownPct;

    const ts = trade.closed_at ?? trade.opened_at;
    const zoned = getZonedParts(ts, timezone);

    equityCurve.push({ date: zoned.dateKey, timestamp: ts, equity: runningEquity, pnl, drawdown, drawdownPct });

    const decSoFar = wins + losses;
    rollingStats.push({
      date: zoned.dateKey,
      winRatePct: decSoFar > 0 ? Number(((wins / decSoFar) * 100).toFixed(1)) : 0,
      avgWin: wins > 0 ? Number((grossProfit / wins).toFixed(2)) : 0,
      avgLoss: losses > 0 ? Number((-grossLoss / losses).toFixed(2)) : 0,
    });

    const openZoned = getZonedParts(trade.opened_at, timezone);
    timePerformance.push({
      x: openZoned.hour * 60 + openZoned.minute,
      label: `${String(openZoned.hour).padStart(2, "0")}:${String(openZoned.minute).padStart(2, "0")}`,
      pnl,
      symbol: trade.symbol,
    });
    durationPerformance.push({
      x: Number(holdMins.toFixed(1)),
      label: formatDurationShort(holdMins),
      pnl,
      symbol: trade.symbol,
    });

    const dayEntry = dayMap.get(zoned.dateKey) ?? { pnl: 0, trades: 0 };
    dayEntry.pnl = Number((dayEntry.pnl + pnl).toFixed(2));
    dayEntry.trades += 1;
    dayMap.set(zoned.dateKey, dayEntry);

    if (!yearMonthMap.has(zoned.year)) yearMonthMap.set(zoned.year, new Map());
    const mMap = yearMonthMap.get(zoned.year)!;
    const mEntry = mMap.get(zoned.monthIndex) ?? { pnl: 0, trades: 0 };
    mEntry.pnl = Number((mEntry.pnl + pnl).toFixed(2));
    mEntry.trades += 1;
    mMap.set(zoned.monthIndex, mEntry);

    pushMap(weekdayMap, zoned.weekday, pnl);
    pushMap(hourMap, `${String(zoned.hour).padStart(2, "0")}:00`, pnl);
    pushMap(sessionMap, getTradingSession(trade.opened_at), pnl);
    pushMap(durationMap, getDurationCategory(holdMins), pnl);
    pushMap(marketMap, trade.market, pnl);
    pushMap(symbolMap, trade.symbol, pnl);

    for (const tag of trade.tags ?? []) {
      if (tag.kind === "strategy") pushMap(strategyMap, tag.name, pnl);
      if (tag.kind === "emotion") pushMap(emotionMap, tag.name, pnl);
      if (tag.kind === "mistake") pushMap(mistakeMap, tag.name, pnl);
    }
  }

  // Daily series & Day Win % & Consecutive Winning/Losing Days
  const sortedDays = Array.from(dayMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  let winningDays = 0;
  let losingDays = 0;
  let breakevenDays = 0;
  let curWinDays = 0;
  let curLossDays = 0;
  let maxConsecutiveWinningDays = 0;
  let maxConsecutiveLosingDays = 0;
  let cumPnl = 0;
  let dailyPeakBal = startingBalance;
  const dailySeries: DailySeriesPoint[] = [];

  for (const [date, d] of sortedDays) {
    if (d.pnl > 0) {
      winningDays += 1;
      curWinDays += 1;
      curLossDays = 0;
      if (curWinDays > maxConsecutiveWinningDays) maxConsecutiveWinningDays = curWinDays;
    } else if (d.pnl < 0) {
      losingDays += 1;
      curLossDays += 1;
      curWinDays = 0;
      if (curLossDays > maxConsecutiveLosingDays) maxConsecutiveLosingDays = curLossDays;
    } else {
      breakevenDays += 1;
      curWinDays = 0;
      curLossDays = 0;
    }
    cumPnl = Number((cumPnl + d.pnl).toFixed(2));
    const bal = Number((startingBalance + cumPnl).toFixed(2));
    if (bal > dailyPeakBal) dailyPeakBal = bal;
    const dd = Number((bal - dailyPeakBal).toFixed(2)); // negative or 0 for underwater chart
    dailySeries.push({ date, dailyPnl: d.pnl, cumulativePnl: cumPnl, accountBalance: bal, drawdown: dd, trades: d.trades });
  }

  const decisiveDays = winningDays + losingDays;
  const dayWinRate = decisiveDays > 0 ? winningDays / decisiveDays : null;

  const netPnl = Number((grossProfit - grossLoss).toFixed(2));
  const decisive = wins + losses;
  const winRate = decisive > 0 ? wins / decisive : null;
  const lossRate = decisive > 0 ? losses / decisive : 0;
  const avgWin = wins > 0 ? grossProfit / wins : 0;
  const avgLoss = losses > 0 ? grossLoss / losses : 0;
  const expectancy = winRate !== null ? Number((winRate * avgWin - lossRate * avgLoss).toFixed(2)) : 0;

  let profitFactor: number | null = null;
  if (grossLoss > 0) profitFactor = Number((grossProfit / grossLoss).toFixed(2));
  else if (grossProfit > 0) profitFactor = Infinity;

  const recoveryFactor =
    maxDrawdown > 0 ? Number((netPnl / maxDrawdown).toFixed(2)) : netPnl > 0 ? Infinity : null;

  const avgRealizedR =
    rValues.length > 0 ? Number((rValues.reduce((a, b) => a + b, 0) / rValues.length).toFixed(2)) : null;
  const avgPlannedRR =
    plannedRRs.length > 0 ? Number((plannedRRs.reduce((a, b) => a + b, 0) / plannedRRs.length).toFixed(2)) : null;
  const avgHoldTimeMins =
    holdMinsList.length > 0 ? Number((holdMinsList.reduce((a, b) => a + b, 0) / holdMinsList.length).toFixed(1)) : null;
  const avgDrawdown =
    drawdownSamples.length > 0 ? Number((drawdownSamples.reduce((a, b) => a + b, 0) / drawdownSamples.length).toFixed(2)) : 0;
  const currentDrawdown = Number((peakEquity - runningEquity).toFixed(2));

  // 6-Axis Edge Score (0-100) matching TradeZella-style radar
  const winPctScore = winRate !== null ? clamp100(winRate * 100) : 0;
  const pfScore = profitFactor === null ? 0 : !Number.isFinite(profitFactor) ? 100 : clamp100((profitFactor / 3) * 100);
  const wlRatio = avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? 3 : 0;
  const avgWinLossScore = clamp100((wlRatio / 2.5) * 100);
  const rfScore = recoveryFactor === null ? 0 : !Number.isFinite(recoveryFactor) ? 100 : clamp100((recoveryFactor / 4) * 100);
  const maxDdScore = clamp100((1 - Math.min(maxDrawdownPct, 0.25) / 0.25) * 100);
  const bestDayPnl = sortedDays.length > 0 ? Math.max(0, ...sortedDays.map(([, d]) => d.pnl)) : 0;
  const consistencyScore =
    netPnl > 0 ? clamp100((1 - Math.min(bestDayPnl / netPnl, 1)) * 125) : decisiveDays > 0 ? clamp100((dayWinRate ?? 0) * 100) : 0;

  const overallEdgeScore =
    closedTrades.length === 0
      ? 0
      : Number(
          (
            winPctScore * 0.2 +
            pfScore * 0.2 +
            avgWinLossScore * 0.15 +
            rfScore * 0.15 +
            maxDdScore * 0.15 +
            consistencyScore * 0.15
          ).toFixed(2)
        );

  // Yearly calendar rows (Jan..Dec + Total)
  const yearlyCalendar: YearlyCalendarRow[] = Array.from(yearMonthMap.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, mMap]) => {
      let totalPnl = 0;
      let totalTrades = 0;
      const months = MONTH_LABELS.map((label, monthIndex) => {
        const entry = mMap.get(monthIndex) ?? { pnl: 0, trades: 0 };
        totalPnl = Number((totalPnl + entry.pnl).toFixed(2));
        totalTrades += entry.trades;
        return { monthIndex, label, pnl: entry.pnl, trades: entry.trades };
      });
      return { year, months, totalPnl, totalTrades };
    });

  const symbolBuckets = buildBreakdown(symbolMap).sort((a, b) => b.netPnl - a.netPnl);
  const WEEKDAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const todayKey = getZonedParts(new Date().toISOString(), timezone).dateKey;
  const todayEntry = dayMap.get(todayKey);

  return {
    totalTrades: closedTrades.length,
    wins,
    losses,
    breakeven,
    longCount,
    shortCount,
    netPnl,
    grossProfit: Number(grossProfit.toFixed(2)),
    grossLoss: Number(grossLoss.toFixed(2)),
    winRate,
    dayWinRate,
    winningDays,
    losingDays,
    breakevenDays,
    maxConsecutiveWinningDays,
    maxConsecutiveLosingDays,
    profitFactor,
    recoveryFactor,
    avgWin: Number(avgWin.toFixed(2)),
    avgLoss: Number(avgLoss.toFixed(2)),
    expectancy,
    avgRealizedR,
    avgPlannedRR,
    avgHoldTimeMins,
    maxDrawdown,
    avgDrawdown,
    maxDrawdownPct,
    currentDrawdown,
    largestWin: Number(largestWin.toFixed(2)),
    largestLoss: Number(largestLoss.toFixed(2)),
    longestWinStreak,
    longestLossStreak,
    currentLossStreak: curLossStreak,
    todayPnl: todayEntry ? todayEntry.pnl : 0,
    todayTradesCount: todayEntry ? todayEntry.trades : 0,
    afterLossWinRate: afterLossDecisive > 0 ? afterLossWins / afterLossDecisive : null,
    afterLossTrades,
    edgeScore: {
      overall: overallEdgeScore,
      winPct: winPctScore,
      profitFactor: pfScore,
      avgWinLoss: avgWinLossScore,
      recoveryFactor: rfScore,
      maxDrawdown: maxDdScore,
      consistency: consistencyScore,
    },
    equityCurve,
    dailySeries,
    rollingStats,
    timePerformance,
    durationPerformance,
    calendarHeatmap: sortedDays.map(([date, v]) => ({ date, pnl: v.pnl, trades: v.trades })),
    yearlyCalendar,
    byWeekday: buildBreakdown(weekdayMap).sort((a, b) => WEEKDAY_ORDER.indexOf(a.label) - WEEKDAY_ORDER.indexOf(b.label)),
    byHour: buildBreakdown(hourMap).sort((a, b) => a.label.localeCompare(b.label)),
    bySession: buildBreakdown(sessionMap).sort(
      (a, b) => SESSION_ORDER.indexOf(a.label as (typeof SESSION_ORDER)[number]) - SESSION_ORDER.indexOf(b.label as (typeof SESSION_ORDER)[number])
    ),
    byDuration: buildBreakdown(durationMap).sort(
      (a, b) => DURATION_ORDER.indexOf(a.label as (typeof DURATION_ORDER)[number]) - DURATION_ORDER.indexOf(b.label as (typeof DURATION_ORDER)[number])
    ),
    byMarket: buildBreakdown(marketMap),
    topSymbols: symbolBuckets.slice(0, 5),
    bottomSymbols: [...symbolBuckets].reverse().slice(0, 5),
    byStrategy: buildBreakdown(strategyMap).sort((a, b) => b.netPnl - a.netPnl),
    byEmotion: buildBreakdown(emotionMap).sort((a, b) => b.netPnl - a.netPnl),
    byMistake: buildBreakdown(mistakeMap).sort((a, b) => a.netPnl - b.netPnl),
    rDistribution: Object.entries(rBuckets).map(([bucket, count]) => ({ bucket, count })),
  };
}
