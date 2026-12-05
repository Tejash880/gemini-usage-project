import type { Trade } from "@/types/database";
import { computeDashboardMetrics, getZonedParts } from "@/lib/metrics";

export interface SessionStat {
  session: "Asian (00-07 UTC)" | "London (07-12 UTC)" | "NY Overlap (12-16 UTC)" | "NY Afternoon (16-21 UTC)" | "Off-Hours (21-24 UTC)";
  trades: number;
  winRate: number | null;
  netPnl: number;
  avgR: number | null;
}

export interface OvertradingBucket {
  bucket: "Trades 1-2/day" | "Trades 3-4/day" | "Trades 5+/day";
  trades: number;
  winRate: number | null;
  netPnl: number;
}

export interface TradingForensics {
  sampleSize: number;
  statisticalConfidence: "insufficient (<10)" | "early signal (10-19)" | "moderate (20-49)" | "strong (50+)";
  sessions: SessionStat[];
  revengeAudit: {
    rapidReentryCount: number; // opened within 15 min of a losing trade close
    rapidReentryWinRate: number | null;
    rapidReentryNetPnl: number;
    after1LossWinRate: number | null;
    after2ConsecutiveLossesCount: number;
    after2ConsecutiveLossesWinRate: number | null;
    after2ConsecutiveLossesNetPnl: number;
  };
  overtradingDecay: OvertradingBucket[];
  riskDiscipline: {
    noStopLossCount: number;
    noStopLossPct: number;
    noStopLossNetPnl: number;
    withStopLossNetPnl: number;
    avgWinnerHoldMins: number | null;
    avgLoserHoldMins: number | null;
    dispositionEffectWarning: boolean; // holding losers > 1.5x longer than winners
    feeDragPctOfGrossProfit: number | null;
    totalFees: number;
  };
  propFirmRisk: {
    worstSingleDayPnl: number;
    worstSingleDayPct: number | null;
    maxDrawdownPct: number;
    bestDayShareOfNetProfitPct: number | null; // prop consistency rule check
  };
  topMistakeCosts: Array<{ mistake: string; trades: number; netPnl: number }>;
  topStrategyEdges: Array<{ strategy: string; trades: number; winRate: number | null; netPnl: number; expectancy: number }>;
}

function classifyUtcSession(iso: string): SessionStat["session"] {
  const h = new Date(iso).getUTCHours();
  if (h >= 0 && h < 7) return "Asian (00-07 UTC)";
  if (h >= 7 && h < 12) return "London (07-12 UTC)";
  if (h >= 12 && h < 16) return "NY Overlap (12-16 UTC)";
  if (h >= 16 && h < 21) return "NY Afternoon (16-21 UTC)";
  return "Off-Hours (21-24 UTC)";
}

export function computeTradingForensics(
  trades: Trade[],
  options: { startingBalance?: number; timezone?: string } = {}
): TradingForensics {
  const startingBalance = Number(options.startingBalance ?? 0);
  const timezone = options.timezone || "UTC";

  const closed = trades
    .filter((t) => t.status === "closed")
    .sort((a, b) => new Date(a.closed_at ?? a.opened_at).getTime() - new Date(b.closed_at ?? b.opened_at).getTime());

  const base = computeDashboardMetrics(closed, { startingBalance, timezone });
  const n = closed.length;
  const statisticalConfidence: TradingForensics["statisticalConfidence"] =
    n < 10 ? "insufficient (<10)" : n < 20 ? "early signal (10-19)" : n < 50 ? "moderate (20-49)" : "strong (50+)";

  // 1. Session breakdown
  const sessionMap = new Map<SessionStat["session"], { pnls: number[]; rs: number[] }>();
  // 2. Overtrading daily sequence
  const dailySeqCount = new Map<string, number>();
  const overMap = new Map<OvertradingBucket["bucket"], number[]>();
  // 3. Revenge & consecutive loss tracking
  let rapidCount = 0;
  let rapidWins = 0;
  let rapidDecisive = 0;
  let rapidPnl = 0;

  let consecutiveLosses = 0;
  let after2Count = 0;
  let after2Wins = 0;
  let after2Decisive = 0;
  let after2Pnl = 0;
  let lastLossCloseMs: number | null = null;

  // 4. Risk discipline & disposition effect
  let noStopCount = 0;
  let noStopPnl = 0;
  let withStopPnl = 0;
  let totalFees = 0;
  const winHoldMins: number[] = [];
  const lossHoldMins: number[] = [];

  for (const t of closed) {
    const pnl = Number(t.pnl ?? 0);
    const openMs = new Date(t.opened_at).getTime();
    const closeMs = new Date(t.closed_at ?? t.opened_at).getTime();
    const holdMins = Math.max(0, (closeMs - openMs) / 60_000);
    totalFees += Math.abs(Number(t.fees ?? 0));

    // Session
    const sess = classifyUtcSession(t.opened_at);
    const sBucket = sessionMap.get(sess) ?? { pnls: [], rs: [] };
    sBucket.pnls.push(pnl);
    if (t.r_multiple !== null && t.r_multiple !== undefined) sBucket.rs.push(Number(t.r_multiple));
    sessionMap.set(sess, sBucket);

    // Daily trade sequence
    const dayKey = getZonedParts(t.opened_at, timezone).dateKey;
    const seq = (dailySeqCount.get(dayKey) ?? 0) + 1;
    dailySeqCount.set(dayKey, seq);
    const oBucket: OvertradingBucket["bucket"] =
      seq <= 2 ? "Trades 1-2/day" : seq <= 4 ? "Trades 3-4/day" : "Trades 5+/day";
    const oArr = overMap.get(oBucket) ?? [];
    oArr.push(pnl);
    overMap.set(oBucket, oArr);

    // Revenge rapid re-entry (< 15 min after losing trade close)
    if (lastLossCloseMs !== null && openMs >= lastLossCloseMs && openMs - lastLossCloseMs <= 15 * 60_000) {
      rapidCount += 1;
      rapidPnl += pnl;
      if (pnl > 0) { rapidWins += 1; rapidDecisive += 1; }
      else if (pnl < 0) { rapidDecisive += 1; }
    }

    // After 2+ consecutive losses
    if (consecutiveLosses >= 2) {
      after2Count += 1;
      after2Pnl += pnl;
      if (pnl > 0) { after2Wins += 1; after2Decisive += 1; }
      else if (pnl < 0) { after2Decisive += 1; }
    }

    if (pnl < 0) {
      consecutiveLosses += 1;
      lastLossCloseMs = closeMs;
      if (closeMs > openMs) lossHoldMins.push(holdMins);
    } else if (pnl > 0) {
      consecutiveLosses = 0;
      lastLossCloseMs = null;
      if (closeMs > openMs) winHoldMins.push(holdMins);
    } else {
      consecutiveLosses = 0;
      lastLossCloseMs = null;
    }

    // Stop loss discipline
    if (t.stop_loss === null || t.stop_loss === undefined) {
      noStopCount += 1;
      noStopPnl += pnl;
    } else {
      withStopPnl += pnl;
    }
  }

  const sessions: SessionStat[] = Array.from(sessionMap.entries()).map(([session, data]) => {
    const w = data.pnls.filter((p) => p > 0).length;
    const l = data.pnls.filter((p) => p < 0).length;
    return {
      session,
      trades: data.pnls.length,
      winRate: w + l > 0 ? Number((w / (w + l)).toFixed(3)) : null,
      netPnl: Number(data.pnls.reduce((a, b) => a + b, 0).toFixed(2)),
      avgR: data.rs.length > 0 ? Number((data.rs.reduce((a, b) => a + b, 0) / data.rs.length).toFixed(2)) : null,
    };
  });

  const overOrder: OvertradingBucket["bucket"][] = ["Trades 1-2/day", "Trades 3-4/day", "Trades 5+/day"];
  const overtradingDecay: OvertradingBucket[] = overOrder
    .filter((b) => overMap.has(b))
    .map((bucket) => {
      const arr = overMap.get(bucket) ?? [];
      const w = arr.filter((p) => p > 0).length;
      const l = arr.filter((p) => p < 0).length;
      return {
        bucket,
        trades: arr.length,
        winRate: w + l > 0 ? Number((w / (w + l)).toFixed(3)) : null,
        netPnl: Number(arr.reduce((a, b) => a + b, 0).toFixed(2)),
      };
    });

  const avgWinnerHoldMins =
    winHoldMins.length > 0 ? Number((winHoldMins.reduce((a, b) => a + b, 0) / winHoldMins.length).toFixed(1)) : null;
  const avgLoserHoldMins =
    lossHoldMins.length > 0 ? Number((lossHoldMins.reduce((a, b) => a + b, 0) / lossHoldMins.length).toFixed(1)) : null;
  const dispositionEffectWarning =
    avgWinnerHoldMins !== null && avgLoserHoldMins !== null && avgLoserHoldMins > avgWinnerHoldMins * 1.5;

  const dailyPnls = base.calendarHeatmap.map((d) => d.pnl);
  const worstSingleDayPnl = dailyPnls.length > 0 ? Math.min(0, ...dailyPnls) : 0;
  const bestSingleDayPnl = dailyPnls.length > 0 ? Math.max(0, ...dailyPnls) : 0;
  const worstSingleDayPct =
    startingBalance > 0 && worstSingleDayPnl < 0 ? Number((Math.abs(worstSingleDayPnl) / startingBalance).toFixed(4)) : null;
  const bestDayShareOfNetProfitPct =
    base.netPnl > 0 && bestSingleDayPnl > 0 ? Number((bestSingleDayPnl / base.netPnl).toFixed(3)) : null;

  return {
    sampleSize: n,
    statisticalConfidence,
    sessions,
    revengeAudit: {
      rapidReentryCount: rapidCount,
      rapidReentryWinRate: rapidDecisive > 0 ? Number((rapidWins / rapidDecisive).toFixed(3)) : null,
      rapidReentryNetPnl: Number(rapidPnl.toFixed(2)),
      after1LossWinRate: base.afterLossWinRate !== null ? Number(base.afterLossWinRate.toFixed(3)) : null,
      after2ConsecutiveLossesCount: after2Count,
      after2ConsecutiveLossesWinRate: after2Decisive > 0 ? Number((after2Wins / after2Decisive).toFixed(3)) : null,
      after2ConsecutiveLossesNetPnl: Number(after2Pnl.toFixed(2)),
    },
    overtradingDecay,
    riskDiscipline: {
      noStopLossCount: noStopCount,
      noStopLossPct: n > 0 ? Number((noStopCount / n).toFixed(3)) : 0,
      noStopLossNetPnl: Number(noStopPnl.toFixed(2)),
      withStopLossNetPnl: Number(withStopPnl.toFixed(2)),
      avgWinnerHoldMins,
      avgLoserHoldMins,
      dispositionEffectWarning,
      feeDragPctOfGrossProfit:
        base.grossProfit > 0 ? Number((totalFees / base.grossProfit).toFixed(3)) : null,
      totalFees: Number(totalFees.toFixed(2)),
    },
    propFirmRisk: {
      worstSingleDayPnl: Number(worstSingleDayPnl.toFixed(2)),
      worstSingleDayPct,
      maxDrawdownPct: Number(base.maxDrawdownPct.toFixed(4)),
      bestDayShareOfNetProfitPct,
    },
    topMistakeCosts: base.byMistake.slice(0, 5).map((m) => ({
      mistake: m.label,
      trades: m.trades,
      netPnl: m.netPnl,
    })),
    topStrategyEdges: base.byStrategy.slice(0, 5).map((s) => ({
      strategy: s.label,
      trades: s.trades,
      winRate: s.winRate !== null ? Number(s.winRate.toFixed(3)) : null,
      netPnl: s.netPnl,
      expectancy: s.expectancy,
    })),
  };
}
