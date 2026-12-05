import { describe, expect, it } from "vitest";
import {
  formatMetaApiProvisioningError,
  isMetaApiPendingHistoryResponse,
  pairMetaApiDealsToTrades,
  normalizeExternalTrade,
} from "@/lib/brokers/adapters";
import { normalizeSymbolRoot, calculateMultiAssetGrossPnl } from "@/lib/metrics/instruments";
import { mapAndValidateCsvRows, autoDetectMapping, parseCsvText } from "@/lib/csv/parser";
import { normalizeTimeZone } from "@/lib/utils/format";

describe("MetaApi deal pairing & multi-asset normalization", () => {
  it("pairs scaled-in MT5 entry and exit deals, preserves SL/TP, and computes net PnL and R-multiple", () => {
    const trades = pairMetaApiDealsToTrades(
      [
        {
          id: "d1",
          positionId: "998877",
          symbol: "EURUSD",
          type: "DEAL_TYPE_BUY",
          entryType: "DEAL_ENTRY_IN",
          volume: 0.5,
          price: 1.08,
          stopLoss: 1.075,
          takeProfit: 1.095,
          commission: -1.75,
          swap: 0,
          profit: 0,
          time: "2026-02-10T08:00:00Z",
        },
        {
          id: "d2",
          positionId: "998877",
          symbol: "EURUSD",
          type: "DEAL_TYPE_BUY",
          entryType: "DEAL_ENTRY_IN",
          volume: 0.5,
          price: 1.082,
          stopLoss: 1.075,
          takeProfit: 1.095,
          commission: -1.75,
          swap: 0,
          profit: 0,
          time: "2026-02-10T08:05:00Z",
        },
        {
          id: "d3",
          positionId: "998877",
          symbol: "EURUSD",
          type: "DEAL_TYPE_SELL",
          entryType: "DEAL_ENTRY_OUT",
          volume: 1.0,
          price: 1.091,
          stopLoss: 1.075,
          takeProfit: 1.095,
          commission: -3.5,
          swap: -2.0,
          profit: 1000,
          time: "2026-02-10T10:30:00Z",
        },
      ],
      "mt5",
      "12345678-1111-2222-3333-444455556666"
    );

    expect(trades).toHaveLength(1);
    const t = trades[0]!;
    expect(t.symbol).toBe("EURUSD");
    expect(t.side).toBe("long");
    expect(t.quantity).toBe(1);
    expect(t.entry_price).toBeCloseTo(1.081, 4);
    expect(t.exit_price).toBeCloseTo(1.091, 4);
    expect(t.stop_loss).toBe(1.075);
    expect(t.take_profit).toBe(1.095);
    expect(t.fees).toBe(9);
    // gross profit 1000 + (-1.75 - 1.75 - 3.5 - 2.0 = -9) = 991
    expect(t.pnl).toBe(991);
    // risk = (1.081 - 1.075) * 100000 * 1 = 600; R = 991 / 600 = 1.65
    expect(t.r_multiple).toBe(1.65);
    expect(t.external_id).toBe("mt5:12345678:998877");
  });

  it("handles positive swap credits accurately", () => {
    const trades = pairMetaApiDealsToTrades(
      [
        {
          id: "e1",
          positionId: "555",
          symbol: "XAUUSD",
          type: "DEAL_TYPE_BUY",
          entryType: "DEAL_ENTRY_IN",
          volume: 1,
          price: 2600,
          commission: -5,
          swap: 0,
          profit: 0,
          time: "2026-02-10T01:00:00Z",
        },
        {
          id: "x1",
          positionId: "555",
          symbol: "XAUUSD",
          type: "DEAL_TYPE_SELL",
          entryType: "DEAL_ENTRY_OUT",
          volume: 1,
          price: 2610,
          commission: -5,
          swap: 12,
          profit: 1000,
          time: "2026-02-11T01:00:00Z",
        },
      ],
      "mt5",
      "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
    );

    expect(trades[0]?.pnl).toBe(1002);
    expect(trades[0]?.fees).toBe(0);
  });

  it("preserves crypto USDC pairs while stripping MT broker suffixes", () => {
    expect(normalizeSymbolRoot("BTCUSDC")).toBe("BTCUSDC");
    expect(normalizeSymbolRoot("SOLUSDC")).toBe("SOLUSDC");
    expect(normalizeSymbolRoot("EURUSDm")).toBe("EURUSD");
    expect(normalizeSymbolRoot("XAUUSD.pro")).toBe("XAUUSD");
  });

  it("computes forex CSV PnL accurately when explicit pnl column is omitted", () => {
    const csv = [
      "Symbol,Side,Qty,Entry Price,Exit Price,Open Time,Commission,Market",
      "EURUSD,Buy,1,1.0800,1.0850,2026-01-10 10:00:00,7,forex",
    ].join("\n");
    const { headers, rows } = parseCsvText(csv);
    const parsed = mapAndValidateCsvRows(rows, autoDetectMapping(headers), "forex");
    // 50 pips * 1 lot * $10/pip - $7 fees = $493
    expect(parsed[0]?.valid).toBe(true);
    expect(parsed[0]?.data?.pnl).toBe(493);
  });

  it("calculates gross PnL cleanly and normalizes legacy timezones", () => {
    const res = calculateMultiAssetGrossPnl({
      symbol: "XAUUSD",
      market: "forex",
      side: "long",
      entryPrice: 2650,
      exitPrice: 2655,
      quantity: 1,
    });
    expect(res.grossPnl).toBe(500);
    expect(normalizeTimeZone("Asia/Calcutta")).toBe("Asia/Kolkata");
    expect(normalizeTimeZone("INVALID_TZ_NAME")).toBe("UTC");
  });

  it("normalizes external webhook trades with auto-calculated PnL and R-multiple", () => {
    const trade = normalizeExternalTrade(
      {
        externalId: "tv-1",
        symbol: "ES",
        side: "long",
        quantity: 2,
        entryPrice: 5900,
        exitPrice: 5910,
        stopLoss: 5895,
        fees: 8,
        openedAt: "2026-03-01T14:30:00Z",
        market: "futures",
      },
      "tradingview",
      "cccccccc-1111-2222-3333-444444444444"
    );
    // ES = $50/point * 2 contracts * 10 pts = $1000 - $8 fees = $992; risk = 5 * 50 * 2 = $500; R = 1.98
    expect(trade.pnl).toBe(992);
    expect(trade.r_multiple).toBe(1.98);
  });

  it("ignores MT5 balance deals and classifies transient 504/404 MetaApi history responses as pending", () => {
    const trades = pairMetaApiDealsToTrades(
      [
        {
          id: "149488869",
          type: "DEAL_TYPE_BALANCE",
          commission: 0,
          swap: 0,
          profit: 5000,
          time: "2026-11-07T17:29:58.641Z",
        },
        {
          id: "169658796",
          positionId: "1127480268",
          symbol: "XAUUSD",
          type: "DEAL_TYPE_BUY",
          entryType: "DEAL_ENTRY_IN",
          volume: 0.01,
          price: 3645.09,
          commission: -0.05,
          swap: 0,
          profit: 0,
          time: "2026-12-01T06:48:27.500Z",
        },
        {
          id: "169659031",
          positionId: "1127480268",
          symbol: "XAUUSD",
          type: "DEAL_TYPE_SELL",
          entryType: "DEAL_ENTRY_OUT",
          volume: 0.01,
          price: 3645.82,
          commission: 0,
          swap: 0,
          profit: 0.73,
          time: "2026-12-01T06:48:39.952Z",
        },
      ],
      "mt5",
      "dddddddd-1111-2222-3333-444444444444"
    );
    expect(trades).toHaveLength(1);
    expect(trades[0]?.symbol).toBe("XAUUSD");
    expect(trades[0]?.pnl).toBe(0.68);
    expect(trades[0]?.fees).toBe(0.05);

    expect(
      isMetaApiPendingHistoryResponse(504, "It seems like the account is not connected to broker yet")
    ).toBe(true);
    expect(isMetaApiPendingHistoryResponse(404, "Not found")).toBe(true);
    expect(isMetaApiPendingHistoryResponse(401, "Invalid token")).toBe(false);
  });

  it("distinguishes credential errors on known servers from unknown broker server names", () => {
    const knownErr = formatMetaApiProvisioningError({
      status: 400,
      error: "ValidationError",
      message:
        "We were not able to connect to your broker using credentials provided. Please check that servers.dat file you uploaded to your provisioning profile is correct, your MetaTrader login, password and server name.",
      details: "E_UNKNOWN",
      server: "FundingPips-SIM1",
      knownServers: ["FundingPips-SIM1", "FundingPips-SIM", "FundingPips-Trial"],
    });
    expect(knownErr).toContain("login failed using those credentials (E_UNKNOWN)");
    expect(knownErr).not.toContain("could not find broker server");

    const unknownErr = formatMetaApiProvisioningError({
      status: 400,
      error: "ValidationError",
      message:
        "We were not able to connect to your broker using credentials provided. Please check that servers.dat file you uploaded to your provisioning profile is correct, your MetaTrader login, password and server name.",
      details: "E_UNKNOWN",
      server: "FundingPips-SIM99",
      knownServers: ["FundingPips-SIM1", "FundingPips-SIM"],
    });
    expect(unknownErr).toContain("Try one of these matching servers: FundingPips-SIM1, FundingPips-SIM");
  });
});
