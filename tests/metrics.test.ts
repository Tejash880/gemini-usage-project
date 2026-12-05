import { describe, expect, it } from "vitest";
import { computeDashboardMetrics } from "@/lib/metrics";
import type { Trade } from "@/types/database";

function makeTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: crypto.randomUUID(),
    user_id: "user-1",
    market: "stocks",
    symbol: "AAPL",
    side: "long",
    status: "closed",
    quantity: 10,
    entry_price: 100,
    exit_price: 110,
    stop_loss: 95,
    take_profit: 115,
    fees: 2,
    pnl: null,
    r_multiple: null,
    opened_at: "2026-01-10T14:00:00Z",
    closed_at: "2026-01-10T15:00:00Z",
    notes: null,
    lessons: null,
    rating: 4,
    external_id: null,
    source: "manual",
    ai_review: null,
    created_at: "2026-01-10T15:00:00Z",
    ...overrides,
  };
}

describe("computeDashboardMetrics", () => {
  it("handles an empty dataset", () => {
    const m = computeDashboardMetrics([], { startingBalance: 10000 });
    expect(m.totalTrades).toBe(0);
    expect(m.netPnl).toBe(0);
    expect(m.winRate).toBeNull();
    expect(m.profitFactor).toBeNull();
    expect(m.avgRealizedR).toBeNull();
    expect(m.equityCurve).toHaveLength(0);
  });

  it("computes single trade metrics accurately and ignores open trades", () => {
    const trades = [
      makeTrade({ entry_price: 100, exit_price: 110, stop_loss: 95, quantity: 10, fees: 2 }),
      makeTrade({ status: "open", exit_price: null, closed_at: null }),
    ];
    const m = computeDashboardMetrics(trades, { startingBalance: 1000 });
    // Gross = (110 - 100) * 10 = 100; Net = 98; Risk = 5 * 10 = 50; R = 98/50 = 1.96
    expect(m.totalTrades).toBe(1);
    expect(m.netPnl).toBe(98);
    expect(m.winRate).toBe(1);
    expect(m.profitFactor).toBe(Infinity);
    expect(m.avgRealizedR).toBe(1.96);
    expect(m.equityCurve[0]?.equity).toBe(1098);
  });

  it("handles all wins and all losses", () => {
    const allWins = [makeTrade({ pnl: 100 }), makeTrade({ pnl: 200 })];
    const mw = computeDashboardMetrics(allWins);
    expect(mw.winRate).toBe(1);
    expect(mw.profitFactor).toBe(Infinity);
    expect(mw.longestWinStreak).toBe(2);

    const allLosses = [makeTrade({ pnl: -50 }), makeTrade({ pnl: -150 })];
    const ml = computeDashboardMetrics(allLosses, { startingBalance: 1000 });
    expect(ml.winRate).toBe(0);
    expect(ml.profitFactor).toBe(0);
    expect(ml.longestLossStreak).toBe(2);
    expect(ml.maxDrawdown).toBe(200);
    expect(ml.maxDrawdownPct).toBeCloseTo(0.2);
  });

  it("computes short trades correctly", () => {
    const t = makeTrade({
      side: "short",
      entry_price: 200,
      exit_price: 180,
      stop_loss: 210,
      quantity: 5,
      fees: 5,
    });
    const m = computeDashboardMetrics([t]);
    // Gross = (200 - 180) * 5 = 100; Net = 95; Risk = 10 * 5 = 50; R = 1.9
    expect(m.netPnl).toBe(95);
    expect(m.avgRealizedR).toBe(1.9);
  });

  it("returns null R-multiple when stop loss is missing", () => {
    const t = makeTrade({ stop_loss: null, pnl: 120, r_multiple: null });
    const m = computeDashboardMetrics([t]);
    expect(m.avgRealizedR).toBeNull();
  });

  it("excludes breakeven trades from win rate denominator and counts them separately", () => {
    const trades = [
      makeTrade({ pnl: 100 }),
      makeTrade({ pnl: -50 }),
      makeTrade({ pnl: 0 }),
    ];
    const m = computeDashboardMetrics(trades);
    expect(m.wins).toBe(1);
    expect(m.losses).toBe(1);
    expect(m.breakeven).toBe(1);
    expect(m.winRate).toBe(0.5);
    // Expectancy = (0.5 * 100) - (0.5 * 50) = 25
    expect(m.expectancy).toBe(25);
  });

  it("respects user timezone day boundaries for calendar heatmap and weekday grouping", () => {
    // 2026-01-15T02:00:00Z is Jan 15 in UTC, but Jan 14 21:00 in America/New_York
    const t = makeTrade({ closed_at: "2026-01-15T02:00:00Z", pnl: 50 });
    const utcMetrics = computeDashboardMetrics([t], { timezone: "UTC" });
    const nyMetrics = computeDashboardMetrics([t], { timezone: "America/New_York" });

    expect(utcMetrics.calendarHeatmap[0]?.date).toBe("2026-01-15");
    expect(nyMetrics.calendarHeatmap[0]?.date).toBe("2026-01-14");
  });
});
