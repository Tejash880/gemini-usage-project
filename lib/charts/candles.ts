import { normalizeSymbolRoot } from "@/lib/metrics/instruments";
import { httpRequest } from "@/lib/utils/http";
import {
  aggregateCandles4h,
  mapSymbolToBinancePair,
  mapSymbolToYahooTicker,
  normalizeCandles,
  type CandleFetchResult,
  type ChartTimeframe,
  type OhlcCandle,
} from "@/lib/charts/candle-helpers";
import type { MarketType } from "@/types/database";

export * from "@/lib/charts/candle-helpers";

const TIMEFRAME_SECONDS: Record<ChartTimeframe, number> = {
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
};

function computeWindowSeconds(openedAt: string, closedAt: string | null, tf: ChartTimeframe): { startSec: number; endSec: number } {
  const tfSec = TIMEFRAME_SECONDS[tf];
  const openSec = Math.floor(new Date(openedAt).getTime() / 1000);
  const closeSec = closedAt ? Math.floor(new Date(closedAt).getTime() / 1000) : Math.floor(Date.now() / 1000);
  const spanBars = Math.max(10, Math.ceil(Math.max(0, closeSec - openSec) / tfSec));
  const beforeBars = Math.max(60, Math.min(140, spanBars * 2));
  const afterBars = 40;
  const startSec = openSec - beforeBars * tfSec;
  const nowSec = Math.floor(Date.now() / 1000);
  const endSec = Math.min(nowSec, Math.max(closeSec, openSec) + afterBars * tfSec);
  return { startSec, endSec: Math.max(startSec + tfSec * 20, endSec) };
}

async function fetchMetaApiCandles(params: {
  accountId: string;
  symbol: string;
  timeframe: ChartTimeframe;
  startSec: number;
  metaApiToken?: string | null;
}): Promise<OhlcCandle[] | null> {
  const token = params.metaApiToken?.trim() || process.env.METAAPI_TOKEN?.trim();
  if (!token) return null;

  const provBase = "https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai";
  const accRes = await httpRequest<{ state?: string; connectionStatus?: string; region?: string }>(
    `${provBase}/users/current/accounts/${params.accountId}`,
    { headers: { "auth-token": token }, timeoutMs: 6000, retries: 0 }
  ).catch(() => null);

  if (!accRes?.ok || accRes.data?.state !== "DEPLOYED" || accRes.data?.connectionStatus !== "CONNECTED") {
    return null;
  }

  let domain = "agiliumtrade.ai";
  const srvRes = await httpRequest<{ domain?: string }>(
    `${provBase}/users/current/servers/mt-client-api`,
    { headers: { "auth-token": token }, timeoutMs: 5000, retries: 0 }
  ).catch(() => null);
  if (srvRes?.ok && srvRes.data?.domain) domain = srvRes.data.domain;

  const region = accRes.data.region;
  const host = region
    ? `https://mt-market-data-client-api-v1.${region}.${domain}`
    : `https://mt-market-data-client-api-v1.${domain}`;

  const startIso = new Date(params.startSec * 1000).toISOString();
  const url = `${host}/users/current/accounts/${params.accountId}/historical-market-data/symbols/${encodeURIComponent(params.symbol)}/timeframes/${params.timeframe}/candles?startTime=${encodeURIComponent(startIso)}&limit=250`;

  const res = await httpRequest<
    Array<{ time?: string; open?: number; high?: number; low?: number; close?: number; tickVolume?: number }>
  >(url, { headers: { "auth-token": token }, timeoutMs: 8000, retries: 0 }).catch(() => null);

  if (!res?.ok || !Array.isArray(res.data) || res.data.length === 0) {
    return null;
  }

  return normalizeCandles(
    res.data.map((c) => ({
      time: c.time ? Math.floor(new Date(c.time).getTime() / 1000) : 0,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.tickVolume,
    }))
  );
}

async function fetchBinanceCandles(params: {
  symbol: string;
  timeframe: ChartTimeframe;
  startSec: number;
  endSec: number;
}): Promise<{ candles: OhlcCandle[]; pair: string } | null> {
  const pair = mapSymbolToBinancePair(params.symbol);
  const startMs = params.startSec * 1000;
  const endMs = params.endSec * 1000;
  const qs = `symbol=${encodeURIComponent(pair)}&interval=${params.timeframe}&startTime=${startMs}&endTime=${endMs}&limit=250`;

  for (const base of ["https://api.binance.com/api/v3/klines", "https://fapi.binance.com/fapi/v1/klines"]) {
    const res = await httpRequest<Array<Array<string | number>>>(`${base}?${qs}`, {
      timeoutMs: 8000,
      retries: 1,
    }).catch(() => null);

    if (res?.ok && Array.isArray(res.data) && res.data.length > 0) {
      const candles = normalizeCandles(
        res.data.map((k) => ({
          time: Math.floor(Number(k[0]) / 1000),
          open: Number(k[1]),
          high: Number(k[2]),
          low: Number(k[3]),
          close: Number(k[4]),
          volume: Number(k[5]),
        }))
      );
      if (candles.length > 0) return { candles, pair };
    }
  }
  return null;
}

async function fetchYahooCandlesSingle(
  ticker: string,
  timeframe: ChartTimeframe,
  startSec: number,
  endSec: number
): Promise<OhlcCandle[] | null> {
  const yahooInterval = timeframe === "4h" ? "1h" : timeframe;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${yahooInterval}&period1=${startSec}&period2=${endSec}&includePrePost=false`;

  const res = await httpRequest<{
    chart?: {
      result?: Array<{
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
    };
  }>(url, {
    headers: { "User-Agent": "EdgeLog/1.0" },
    timeoutMs: 10_000,
    retries: 1,
  }).catch(() => null);

  const result = res?.data?.chart?.result?.[0];
  const timestamps = result?.timestamp;
  const quote = result?.indicators?.quote?.[0];
  if (!res?.ok || !Array.isArray(timestamps) || timestamps.length === 0 || !quote) {
    return null;
  }

  const raw: Array<Partial<OhlcCandle>> = timestamps.map((ts, i) => ({
    time: ts,
    open: quote.open?.[i] ?? undefined,
    high: quote.high?.[i] ?? undefined,
    low: quote.low?.[i] ?? undefined,
    close: quote.close?.[i] ?? undefined,
    volume: quote.volume?.[i] ?? undefined,
  }));

  const normalized = normalizeCandles(raw);
  if (normalized.length === 0) return null;
  return timeframe === "4h" ? aggregateCandles4h(normalized) : normalized;
}

export async function fetchTradeCandles(params: {
  symbol: string;
  market: MarketType;
  openedAt: string;
  closedAt: string | null;
  timeframe: ChartTimeframe;
  metaApiAccountId?: string | null;
  metaApiToken?: string | null;
}): Promise<CandleFetchResult> {
  const { startSec, endSec } = computeWindowSeconds(params.openedAt, params.closedAt, params.timeframe);

  // 1. Try connected MetaApi MT4/MT5 historical candles first when available
  if (params.metaApiAccountId && (params.market === "forex" || params.market === "futures" || params.market === "other")) {
    const mtCandles = await fetchMetaApiCandles({
      accountId: params.metaApiAccountId,
      symbol: params.symbol,
      timeframe: params.timeframe,
      startSec,
      metaApiToken: params.metaApiToken,
    });
    if (mtCandles && mtCandles.length > 0) {
      return {
        candles: mtCandles,
        source: "metaapi",
        providerSymbol: params.symbol,
        timeframe: params.timeframe,
      };
    }
  }

  // 2. Try Binance public klines for crypto symbols
  if (params.market === "crypto" || /^(BTC|ETH|SOL|XRP|DOGE|ADA|BNB|AVAX)/i.test(normalizeSymbolRoot(params.symbol))) {
    const binance = await fetchBinanceCandles({
      symbol: params.symbol,
      timeframe: params.timeframe,
      startSec,
      endSec,
    });
    if (binance && binance.candles.length > 0) {
      return {
        candles: binance.candles,
        source: "binance",
        providerSymbol: binance.pair,
        timeframe: params.timeframe,
      };
    }
  }

  // 3. Yahoo Finance fallback (auto-steps timeframe to 1h / 1d if older than Yahoo's 5m/15m retention window)
  const ticker = mapSymbolToYahooTicker(params.symbol, params.market);
  const candidates: ChartTimeframe[] =
    params.timeframe === "5m" || params.timeframe === "15m"
      ? [params.timeframe, "1h", "1d"]
      : params.timeframe === "1h" || params.timeframe === "4h"
        ? [params.timeframe, "1d"]
        : ["1d"];

  for (const tf of candidates) {
    const win = computeWindowSeconds(params.openedAt, params.closedAt, tf);
    const candles = await fetchYahooCandlesSingle(ticker, tf, win.startSec, win.endSec);
    if (candles && candles.length > 0) {
      const note =
        ticker === "GC=F"
          ? "Showing COMEX Gold Futures (GC=F) proxy candles."
          : tf !== params.timeframe
            ? `Intraday ${params.timeframe} unavailable for this date; showing ${tf} candles.`
            : undefined;
      return {
        candles,
        source: "yahoo",
        providerSymbol: ticker,
        timeframe: tf,
        ...(note ? { note } : {}),
      };
    }
  }

  return {
    candles: [],
    source: "yahoo",
    providerSymbol: ticker,
    timeframe: params.timeframe,
    note: `No historical OHLC bars available for ${params.symbol} in this date window.`,
  };
}
