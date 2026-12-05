import type { Trade } from "@/types/database";
import { computeDashboardMetrics, getZonedParts } from "@/lib/metrics";

export interface ReportRow {
  label: string;
  winRatePct: number;
  netPnl: number;
  trades: number;
  avgVolume: number;
  avgWin: number;
  avgLoss: number;
}

export interface CrossMatrix {
  rowLabels: string[];
  colLabels: string[];
  cells: Record<string, Record<string, { pnl: number; trades: number; winRatePct: number }>>;
}

export interface CompareFilter {
  symbol: string;
  strategy: string;
  side: "all" | "long" | "short";
  outcome: "all" | "win" | "loss";
  startDate: string;
  endDate: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DURATION_BUCKETS = ["<1m", "1-1:59m", "2-4:59m", "5-9:59m", "10-29:59m", "30-59:59m", "1-1:59h", "2-3:59h", "4h+"] as const;
const PRICE_BUCKETS = [
  "<1.15 (FX Major)",
  "1.15-1.99 (GBP/FX)",
  "2-19.99",
  "20-99.99",
  "100-299.99 (JPY/Eq)",
  "300-999.99",
  "1,000-4,999.99 (Gold/ETH)",
  ">=5,000 (BTC/Indices)",
] as const;

export function getDurationBucket(mins: number): (typeof DURATION_BUCKETS)[number] {
  if (mins < 1) return "<1m";
  if (mins < 2) return "1-1:59m";
  if (mins < 5) return "2-4:59m";
  if (mins < 10) return "5-9:59m";
  if (mins < 30) return "10-29:59m";
  if (mins < 60) return "30-59:59m";
  if (mins < 120) return "1-1:59h";
  if (mins < 240) return "2-3:59h";
  return "4h+";
}

export function getPriceBucket(price: number): (typeof PRICE_BUCKETS)[number] {
  if (price < 1.15) return "<1.15 (FX Major)";
  if (price < 2) return "1.15-1.99 (GBP/FX)";
  if (price < 20) return "2-19.99";
  if (price < 100) return "20-99.99";
  if (price < 300) return "100-299.99 (JPY/Eq)";
  if (price < 1000) return "300-999.99";
  if (price < 5000) return "1,000-4,999.99 (Gold/ETH)";
  return ">=5,000 (BTC/Indices)";
}

function summarizeBucket(label: string, list: Trade[]): ReportRow {
  let wins = 0, losses = 0, gp = 0, gl = 0, vol = 0, net = 0;
  for (const t of list) {
    const p = Number(t.pnl ?? 0);
    net += p;
    vol += Number(t.quantity ?? 0);
    if (p > 0) { wins++; gp += p; }
    else if (p < 0) { losses++; gl += Math.abs(p); }
  }
  const dec = wins + losses;
  return {
    label,
    winRatePct: dec > 0 ? Number(((wins / dec) * 100).toFixed(2)) : 0,
    netPnl: Number(net.toFixed(2)),
    trades: list.length,
    avgVolume: list.length > 0 ? Number((vol / list.length).toFixed(2)) : 0,
    avgWin: wins > 0 ? Number((gp / wins).toFixed(2)) : 0,
    avgLoss: losses > 0 ? Number((-gl / losses).toFixed(2)) : 0,
  };
}

export function buildReportBreakdown(
  trades: Trade[],
  dimension: "days" | "months" | "hours" | "duration" | "symbols" | "instruments" | "prices",
  timezone = "UTC"
): { rows: ReportRow[]; cross: CrossMatrix } {
  const closed = trades.filter((t) => t.status === "closed");
  const groups = new Map<string, Trade[]>();

  const seedLabels: string[] =
    dimension === "days" ? [...WEEKDAYS]
    : dimension === "months" ? [...MONTHS]
    : dimension === "duration" ? [...DURATION_BUCKETS]
    : dimension === "prices" ? [...PRICE_BUCKETS]
    : [];

  for (const lbl of seedLabels) groups.set(lbl, []);

  const rowKeyOf = (t: Trade): string => {
    const z = getZonedParts(t.opened_at, timezone);
    if (dimension === "days") return z.weekday;
    if (dimension === "months") return MONTHS[z.monthIndex] ?? "Jan";
    if (dimension === "hours") return `${String(z.hour).padStart(2, "0")}:00`;
    if (dimension === "duration") {
      const mins = Math.max(0, (new Date(t.closed_at ?? t.opened_at).getTime() - new Date(t.opened_at).getTime()) / 60_000);
      return getDurationBucket(mins);
    }
    if (dimension === "symbols") return t.symbol;
    if (dimension === "instruments") return t.market.toUpperCase();
    return getPriceBucket(Number(t.entry_price));
  };

  for (const t of closed) {
    const k = rowKeyOf(t);
    const arr = groups.get(k) ?? [];
    arr.push(t);
    groups.set(k, arr);
  }

  const rowLabels = Array.from(groups.keys());
  if (dimension === "hours") rowLabels.sort();

  const rows = rowLabels.map((lbl) => summarizeBucket(lbl, groups.get(lbl) ?? []));

  // Cross Analysis: for days/months/hours/duration -> columns = Top 10 symbols; for symbols/instruments/prices -> columns = Months
  const useMonthCols = dimension === "symbols" || dimension === "instruments" || dimension === "prices";
  const symCounts = new Map<string, number>();
  for (const t of closed) symCounts.set(t.symbol, (symCounts.get(t.symbol) ?? 0) + 1);
  const topSymbols = Array.from(symCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([s]) => s);
  const colLabels = useMonthCols ? [...MONTHS] : topSymbols;

  const cells: CrossMatrix["cells"] = {};
  for (const rl of rowLabels) {
    cells[rl] = {};
    for (const cl of colLabels) cells[rl]![cl] = { pnl: 0, trades: 0, winRatePct: 0 };
  }

  for (const t of closed) {
    const rl = rowKeyOf(t);
    const z = getZonedParts(t.opened_at, timezone);
    const cl = useMonthCols ? (MONTHS[z.monthIndex] ?? "Jan") : t.symbol;
    if (!cells[rl] || !cells[rl]![cl]) continue;
    cells[rl]![cl]!.trades += 1;
    cells[rl]![cl]!.pnl = Number((cells[rl]![cl]!.pnl + Number(t.pnl ?? 0)).toFixed(2));
  }

  // Compute winRatePct per cell
  for (const rl of rowLabels) {
    const list = groups.get(rl) ?? [];
    for (const cl of colLabels) {
      const sub = list.filter((t) => {
        const z = getZonedParts(t.opened_at, timezone);
        return (useMonthCols ? MONTHS[z.monthIndex] : t.symbol) === cl;
      });
      const w = sub.filter((t) => Number(t.pnl ?? 0) > 0).length;
      const l = sub.filter((t) => Number(t.pnl ?? 0) < 0).length;
      cells[rl]![cl]!.winRatePct = w + l > 0 ? Number(((w / (w + l)) * 100).toFixed(1)) : 0;
    }
  }

  return { rows, cross: { rowLabels, colLabels, cells } };
}

export function filterTradesForCompare(trades: Trade[], f: CompareFilter): Trade[] {
  return trades.filter((t) => {
    if (t.status !== "closed") return false;
    if (f.symbol && t.symbol.toUpperCase() !== f.symbol.toUpperCase()) return false;
    if (f.strategy && !(t.tags ?? []).some((tg) => tg.name === f.strategy)) return false;
    if (f.side !== "all" && t.side !== f.side) return false;
    if (f.outcome === "win" && !(Number(t.pnl ?? 0) > 0)) return false;
    if (f.outcome === "loss" && !(Number(t.pnl ?? 0) < 0)) return false;
    const d = (t.closed_at ?? t.opened_at).slice(0, 10);
    if (f.startDate && d < f.startDate) return false;
    if (f.endDate && d > f.endDate) return false;
    return true;
  });
}

export function compareTradeGroups(
  trades: Trade[],
  g1: CompareFilter,
  g2: CompareFilter,
  options: { startingBalance?: number; timezone?: string } = {}
) {
  return {
    group1: computeDashboardMetrics(filterTradesForCompare(trades, g1), options),
    group2: computeDashboardMetrics(filterTradesForCompare(trades, g2), options),
  };
}

export interface MonteCarloSummary {
  simulations: number;
  numTrades: number;
  startingBalance: number;
  sampleSize: number;
  p10EndingEquity: number;
  p50EndingEquity: number;
  p90EndingEquity: number;
  medianMaxDrawdownPct: number;
  worstMaxDrawdownPct: number;
  profitableRunPct: number;
  riskOfRuinPct: number;
  propBreachPct: number;
  samplePaths: Array<{ step: number; p10: number; p50: number; p90: number }>;
}

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx]!;
}

/**
 * Bootstraps closed trade P&L outcomes to project P10/P50/P90 future equity curves
 * and drawdown probabilities over N future trades.
 */
export function runMonteCarloSimulation(
  trades: Trade[],
  options: { startingBalance?: number; numTrades?: number; simulations?: number } = {}
): MonteCarloSummary {
  const closedPnls = trades
    .filter((t) => t.status === "closed" && t.pnl !== null)
    .map((t) => Number(t.pnl));

  const startingBalance = Math.max(100, Number(options.startingBalance || 10000));
  const numTrades = Math.min(250, Math.max(10, Math.round(options.numTrades ?? 100)));
  const simulations = Math.min(1000, Math.max(50, Math.round(options.simulations ?? 300)));

  if (closedPnls.length === 0) {
    return {
      simulations,
      numTrades,
      startingBalance,
      sampleSize: 0,
      p10EndingEquity: startingBalance,
      p50EndingEquity: startingBalance,
      p90EndingEquity: startingBalance,
      medianMaxDrawdownPct: 0,
      worstMaxDrawdownPct: 0,
      profitableRunPct: 0,
      riskOfRuinPct: 0,
      propBreachPct: 0,
      samplePaths: [{ step: 0, p10: startingBalance, p50: startingBalance, p90: startingBalance }],
    };
  }

  const rand = createSeededRng(20261204);
  const stepBuckets: number[][] = Array.from({ length: numTrades + 1 }, () => []);
  const endEquities: number[] = [];
  const maxDrawdownsPct: number[] = [];
  let profitableCount = 0;
  let ruinCount = 0;
  let propBreachCount = 0;

  for (let sim = 0; sim < simulations; sim++) {
    let eq = startingBalance;
    let peak = startingBalance;
    let maxDdPct = 0;
    let ruined = false;
    let propBreached = false;
    stepBuckets[0]!.push(eq);

    for (let step = 1; step <= numTrades; step++) {
      const idx = Math.floor(rand() * closedPnls.length);
      eq += closedPnls[idx]!;
      if (eq > peak) peak = eq;
      const ddPct = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
      if (ddPct > maxDdPct) maxDdPct = ddPct;
      if (eq <= startingBalance * 0.5) ruined = true;
      if (eq <= startingBalance * 0.9) propBreached = true;
      stepBuckets[step]!.push(Number(eq.toFixed(2)));
    }

    endEquities.push(Number(eq.toFixed(2)));
    maxDrawdownsPct.push(Number(maxDdPct.toFixed(2)));
    if (eq > startingBalance) profitableCount += 1;
    if (ruined) ruinCount += 1;
    if (propBreached) propBreachCount += 1;
  }

  endEquities.sort((a, b) => a - b);
  maxDrawdownsPct.sort((a, b) => a - b);

  // Sample every 5 steps (plus step 0 and final step) to keep chart clean & lightweight
  const samplePaths: Array<{ step: number; p10: number; p50: number; p90: number }> = [];
  for (let step = 0; step <= numTrades; step++) {
    if (step === 0 || step === numTrades || step % 5 === 0) {
      const vals = stepBuckets[step]!.sort((a, b) => a - b);
      samplePaths.push({
        step,
        p10: Number(percentile(vals, 0.1).toFixed(2)),
        p50: Number(percentile(vals, 0.5).toFixed(2)),
        p90: Number(percentile(vals, 0.9).toFixed(2)),
      });
    }
  }

  return {
    simulations,
    numTrades,
    startingBalance,
    sampleSize: closedPnls.length,
    p10EndingEquity: Number(percentile(endEquities, 0.1).toFixed(2)),
    p50EndingEquity: Number(percentile(endEquities, 0.5).toFixed(2)),
    p90EndingEquity: Number(percentile(endEquities, 0.9).toFixed(2)),
    medianMaxDrawdownPct: Number(percentile(maxDrawdownsPct, 0.5).toFixed(2)),
    worstMaxDrawdownPct: Number((maxDrawdownsPct[maxDrawdownsPct.length - 1] ?? 0).toFixed(2)),
    profitableRunPct: Number(((profitableCount / simulations) * 100).toFixed(1)),
    riskOfRuinPct: Number(((ruinCount / simulations) * 100).toFixed(1)),
    propBreachPct: Number(((propBreachCount / simulations) * 100).toFixed(1)),
    samplePaths,
  };
}
