import { describe, expect, it } from "vitest";
import {
  aggregateCandles4h,
  chooseDefaultTimeframe,
  mapSymbolToBinancePair,
  mapSymbolToYahooTicker,
  normalizeCandles,
} from "@/lib/charts/candles";

describe("Multi-source chart candle helpers", () => {
  it("maps forex, gold, index, crypto, and equity symbols to Yahoo Finance tickers", () => {
    expect(mapSymbolToYahooTicker("EURUSDm", "forex")).toBe("EURUSD=X");
    expect(mapSymbolToYahooTicker("XAUUSD.pro", "forex")).toBe("GC=F");
    expect(mapSymbolToYahooTicker("NAS100", "forex")).toBe("NQ=F");
    expect(mapSymbolToYahooTicker("BTCUSDT", "crypto")).toBe("BTC-USD");
    expect(mapSymbolToYahooTicker("NVDA", "stocks")).toBe("NVDA");
  });

  it("maps crypto symbols cleanly to Binance pairs", () => {
    expect(mapSymbolToBinancePair("BTCUSDT")).toBe("BTCUSDT");
    expect(mapSymbolToBinancePair("SOLUSDC")).toBe("SOLUSDC");
    expect(mapSymbolToBinancePair("ETHUSD")).toBe("ETHUSDT");
    expect(mapSymbolToBinancePair("BTC")).toBe("BTCUSDT");
  });

  it("normalizes, deduplicates, sorts ascending, and rolls 1h bars up to 4h candles", () => {
    const cleaned = normalizeCandles([
      { time: 14400 + 3600, open: 102, high: 106, low: 101, close: 105, volume: 10 },
      { time: 14400, open: 100, high: 103, low: 99, close: 102, volume: 15 },
      { time: 14400, open: 100, high: 104, low: 99, close: 102.5, volume: 20 }, // duplicate timestamp
      { time: 0, open: NaN, high: 100, low: 90, close: 95 }, // invalid
    ]);
    expect(cleaned).toHaveLength(2);
    expect(cleaned[0]?.time).toBe(14400);
    expect(cleaned[0]?.high).toBe(104);

    const h4 = aggregateCandles4h(cleaned);
    expect(h4).toHaveLength(1);
    expect(h4[0]).toEqual({
      time: 14400,
      open: 100,
      high: 106,
      low: 99,
      close: 105,
      volume: 30,
    });
  });

  it("picks sensible default chart timeframes from trade duration", () => {
    expect(chooseDefaultTimeframe("2026-12-01T10:00:00Z", "2026-12-01T11:30:00Z")).toBe("5m");
    expect(chooseDefaultTimeframe("2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z")).toBe("15m");
    expect(chooseDefaultTimeframe("2026-11-20T10:00:00Z", "2026-11-25T10:00:00Z")).toBe("1h");
    expect(chooseDefaultTimeframe("2026-10-01T10:00:00Z", "2026-12-01T10:00:00Z")).toBe("1d");
  });
});
