import { describe, expect, it } from "vitest";
import {
  decodeMtSecret,
  encodeMtSecret,
  extractDepositBalanceFromDeals,
  generateMt5WebhookEaScript,
  mapMetaApiPositionsToTrades,
} from "@/lib/brokers/adapters";
import { computeDashboardMetrics, getDurationCategory, getTradingSession } from "@/lib/metrics";
import { calculateRecommendedPositionSize } from "@/lib/metrics/lot-sizing";
import { evaluateTradingRule, formatRuleConditionDisplay } from "@/lib/metrics/rules";
import { getPriceBucket, runMonteCarloSimulation } from "@/lib/metrics/reports";
import type { Trade } from "@/types/database";

function makeTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: crypto.randomUUID(),
    user_id: "u1",
    market: "forex",
    symbol: "XAUUSD",
    side: "long",
    status: "closed",
    quantity: 0.1,
    entry_price: 2600,
    exit_price: 2610,
    stop_loss: 2595,
    take_profit: 2615,
    fees: 1,
    pnl: 99,
    r_multiple: 1.98,
    opened_at: "2026-04-01T14:00:00Z",
    closed_at: "2026-04-01T15:30:00Z",
    notes: null,
    lessons: null,
    rating: 4,
    external_id: null,
    source: "manual",
    ai_review: null,
    created_at: "2026-04-01T15:30:00Z",
    ...overrides,
  };
}

describe("Personal MetaApi token encoding, open MT5 positions, balance & EA generation", () => {
  it("encodes/decodes investor password with optional personal MetaApi token", () => {
    const plain = encodeMtSecret("pass123", "");
    expect(plain).toBe("pass123");
    expect(decodeMtSecret(plain)).toEqual({ investorPassword: "pass123", metaApiToken: null });

    const withToken = encodeMtSecret("pass{123}", "jwt.metaapi.token");
    expect(decodeMtSecret(withToken)).toEqual({
      investorPassword: "pass{123}",
      metaApiToken: "jwt.metaapi.token",
    });

    // Handles raw passwords that happen to start with "{"
    expect(decodeMtSecret("{rawpassword")).toEqual({
      investorPassword: "{rawpassword",
      metaApiToken: null,
    });
  });

  it("accepts long 2600+ char multi-scoped RS512 MetaApi JWT tokens", () => {
    const longToken = "eyJ" + "a".repeat(2650) + ".sig";
    const encoded = encodeMtSecret("9*MR!OUZe", longToken);
    expect(encoded.length).toBeGreaterThan(2600);
    expect(decodeMtSecret(encoded)).toEqual({
      investorPassword: "9*MR!OUZe",
      metaApiToken: longToken,
    });
  });

  it("extracts initial MT5 balance deposit from DEAL_TYPE_BALANCE deals", () => {
    const bal = extractDepositBalanceFromDeals([
      { id: "d1", type: "DEAL_TYPE_BALANCE", profit: 5000, time: "2026-03-01T00:00:00Z" },
      { id: "d2", type: "DEAL_TYPE_BALANCE", profit: 1000, time: "2026-03-05T00:00:00Z" },
    ]);
    expect(bal).toBe(5000);
    expect(extractDepositBalanceFromDeals([])).toBeNull();
  });

  it("maps live open MT5 positions to status='open' trades with open-<id> external_id", () => {
    const mapped = mapMetaApiPositionsToTrades(
      [
        {
          id: "445566",
          symbol: "EURUSD",
          type: "POSITION_TYPE_SELL",
          volume: 0.5,
          openPrice: 1.09,
          stopLoss: 1.095,
          takeProfit: 1.08,
          commission: -2,
          swap: -0.5,
          time: "2026-04-02T09:00:00Z",
        },
      ],
      "mt5",
      "12345678-aaaa-bbbb-cccc-111122223333"
    );
    expect(mapped).toHaveLength(1);
    expect(mapped[0]!.status).toBe("open");
    expect(mapped[0]!.side).toBe("short");
    expect(mapped[0]!.pnl).toBeNull();
    expect(mapped[0]!.external_id).toBe("mt5:12345678:open-445566");
  });

  it("generates a valid MQL5 EdgeLogAutoSync script targeting /api/brokers/webhook", () => {
    const script = generateMt5WebhookEaScript("http://localhost:3000/api/brokers/webhook", "tok_abc123");
    expect(script).toContain("EdgeLogAutoSync.mq5");
    expect(script).toContain('input string EdgeLogWebhookUrl   = "http://localhost:3000/api/brokers/webhook";');
    expect(script).toContain('input string EdgeLogWebhookToken = "tok_abc123";');
    expect(script).toContain("x-edgelog-token:");
    expect(script).toContain("WebRequest");
  });
});

describe("Position Size / Lot Calculator, Sessions, Durations & Monte Carlo", () => {
  it("computes forex & gold lot sizes accurately", () => {
    // 1% of $10,000 = $100 risk. XAUUSD: 1.00 lot = 100 oz; $5 SL => $500 risk per 1.0 lot => 0.20 lots.
    const gold = calculateRecommendedPositionSize({
      accountBalance: 10000,
      riskPct: 1,
      symbol: "XAUUSD",
      market: "forex",
      entryPrice: 2600,
      stopLoss: 2595,
      takeProfit: 2615,
    });
    expect(gold.valid).toBe(true);
    expect(gold.recommendedQuantity).toBe(0.2);
    expect(gold.unitLabel).toBe("lots");
    expect(gold.plannedRR).toBe(3);

    // EURUSD 1% of $10,000 = $100 risk, 20 pips (0.0020) SL -> $200 risk per 1.0 lot -> 0.50 lots
    const eurusd = calculateRecommendedPositionSize({
      accountBalance: 10000,
      riskPct: 1,
      symbol: "EURUSD",
      market: "forex",
      entryPrice: 1.08,
      stopLoss: 1.078,
    });
    expect(eurusd.valid).toBe(true);
    expect(eurusd.recommendedQuantity).toBe(0.5);
    expect(eurusd.stopDistancePips).toBe(20);
  });

  it("classifies trading sessions, hold duration categories, and FX/Gold price buckets", () => {
    expect(getTradingSession("2026-04-01T03:00:00Z")).toBe("Asian");
    expect(getTradingSession("2026-04-01T09:00:00Z")).toBe("London");
    expect(getTradingSession("2026-04-01T15:00:00Z")).toBe("New York");
    expect(getTradingSession("2026-04-01T22:00:00Z")).toBe("After Hours");

    expect(getDurationCategory(5)).toBe("Scalp (<15m)");
    expect(getDurationCategory(90)).toBe("Intraday (15m-4h)");
    expect(getDurationCategory(360)).toBe("Swing (>4h)");

    expect(getPriceBucket(1.085)).toBe("<1.15 (FX Major)");
    expect(getPriceBucket(2600)).toBe("1,000-4,999.99 (Gold/ETH)");

    const metrics = computeDashboardMetrics(
      [
        makeTrade({ opened_at: "2026-04-01T02:00:00Z", closed_at: "2026-04-01T02:05:00Z", pnl: 50 }),
        makeTrade({ opened_at: "2026-04-01T14:00:00Z", closed_at: "2026-04-01T20:00:00Z", pnl: -25 }),
      ],
      { startingBalance: 5000 }
    );
    expect(metrics.bySession.find((s) => s.label === "Asian")?.netPnl).toBe(50);
    expect(metrics.bySession.find((s) => s.label === "New York")?.netPnl).toBe(-25);
    expect(metrics.byDuration.find((d) => d.label === "Scalp (<15m)")?.trades).toBe(1);
    expect(metrics.byDuration.find((d) => d.label === "Swing (>4h)")?.trades).toBe(1);
    expect(metrics.currentLossStreak).toBe(1);
  });

  it("runs deterministic 100-trade Monte Carlo expectancy simulation", () => {
    const trades = [
      makeTrade({ pnl: 150 }),
      makeTrade({ pnl: 120 }),
      makeTrade({ pnl: -60 }),
    ];
    const sim = runMonteCarloSimulation(trades, { startingBalance: 10000, numTrades: 100, simulations: 200 });
    expect(sim.sampleSize).toBe(3);
    expect(sim.p90EndingEquity).toBeGreaterThanOrEqual(sim.p50EndingEquity);
    expect(sim.p50EndingEquity).toBeGreaterThanOrEqual(sim.p10EndingEquity);
    expect(sim.p50EndingEquity).toBeGreaterThan(10000);
    expect(sim.samplePaths.length).toBeGreaterThan(10);
  });

  it("evaluates auto-verified trading rules including DB-safe custom max_trades rules", () => {
    expect(formatRuleConditionDisplay("custom", "max_trades:3")).toBe("<= 3 trades/day");
    expect(
      evaluateTradingRule({
        ruleType: "custom",
        name: "Max 3 setups",
        conditionValue: "max_trades:3",
        todayTradesCount: 2,
        slCount: 2,
        playbookCount: 2,
        worstTradePnl: -25,
        netDayPnl: 120,
      })
    ).toBe(true);
    expect(
      evaluateTradingRule({
        ruleType: "custom",
        name: "Max 3 setups",
        conditionValue: "max_trades:3",
        todayTradesCount: 4,
        slCount: 4,
        playbookCount: 4,
        worstTradePnl: -25,
        netDayPnl: 120,
      })
    ).toBe(false);
    expect(
      evaluateTradingRule({
        ruleType: "max_loss_day",
        name: "Daily Max Loss",
        conditionValue: "$200",
        todayTradesCount: 2,
        slCount: 2,
        playbookCount: 2,
        worstTradePnl: -210,
        netDayPnl: -210,
      })
    ).toBe(false);
  });
});
