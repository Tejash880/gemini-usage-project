import { normalizeSymbolRoot } from "@/lib/metrics/instruments";
import type { MarketType } from "@/types/database";

export type ChartTimeframe = "5m" | "15m" | "1h" | "4h" | "1d";
export type CandleSource = "metaapi" | "binance" | "yahoo";

export interface OhlcCandle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface CandleFetchResult {
  candles: OhlcCandle[];
  source: CandleSource;
  providerSymbol: string;
  timeframe: ChartTimeframe;
  note?: string;
}

const YAHOO_INDEX_COMMODITY_MAP: Record<string, string> = {
  XAUUSD: "GC=F",
  GOLD: "GC=F",
  XAGUSD: "SI=F",
  SILVER: "SI=F",
  US30: "YM=F",
  DJ30: "YM=F",
  WS30: "YM=F",
  NAS100: "NQ=F",
  USTEC: "NQ=F",
  NDX: "NQ=F",
  US100: "NQ=F",
  SPX500: "ES=F",
  US500: "ES=F",
  SP500: "ES=F",
  GER40: "^GDAXI",
  DE40: "^GDAXI",
  DAX: "^GDAXI",
  UK100: "^FTSE",
  USOIL: "CL=F",
  WTI: "CL=F",
  UKOIL: "BZ=F",
  BRENT: "BZ=F",
  ES: "ES=F",
  MES: "ES=F",
  NQ: "NQ=F",
  MNQ: "NQ=F",
  YM: "YM=F",
  MYM: "YM=F",
  RTY: "RTY=F",
  CL: "CL=F",
  MCL: "CL=F",
  GC: "GC=F",
  MGC: "GC=F",
};

export function chooseDefaultTimeframe(openedAt: string, closedAt: string | null): ChartTimeframe {
  const openMs = new Date(openedAt).getTime();
  const closeMs = closedAt ? new Date(closedAt).getTime() : Date.now();
  const durationHours = Math.max(0, (closeMs - openMs) / 3_600_000);
  if (durationHours <= 6) return "5m";
  if (durationHours <= 48) return "15m";
  if (durationHours <= 240) return "1h";
  if (durationHours <= 1080) return "4h";
  return "1d";
}

export function normalizeCandles(raw: Array<Partial<OhlcCandle> | null | undefined>): OhlcCandle[] {
  const byTime = new Map<number, OhlcCandle>();
  for (const c of raw) {
    if (!c) continue;
    const t = Math.floor(Number(c.time));
    const o = Number(c.open);
    const h = Number(c.high);
    const l = Number(c.low);
    const cl = Number(c.close);
    if (
      !Number.isFinite(t) ||
      t <= 0 ||
      !Number.isFinite(o) ||
      !Number.isFinite(h) ||
      !Number.isFinite(l) ||
      !Number.isFinite(cl)
    ) {
      continue;
    }
    const vol = c.volume !== undefined && Number.isFinite(Number(c.volume)) ? Number(c.volume) : undefined;
    byTime.set(t, { time: t, open: o, high: h, low: l, close: cl, ...(vol !== undefined ? { volume: vol } : {}) });
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

export function aggregateCandles4h(hourlyCandles: OhlcCandle[]): OhlcCandle[] {
  const sorted = normalizeCandles(hourlyCandles);
  const buckets = new Map<number, OhlcCandle>();
  for (const c of sorted) {
    const bucketTime = Math.floor(c.time / 14400) * 14400;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, { ...c, time: bucketTime });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      if (c.volume !== undefined) {
        existing.volume = (existing.volume ?? 0) + c.volume;
      }
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

export function mapSymbolToBinancePair(symbol: string): string {
  const root = normalizeSymbolRoot(symbol);
  if (root.endsWith("USDT") || root.endsWith("USDC") || root.endsWith("BUSD")) {
    return root;
  }
  if (root.endsWith("USD") && root.length > 3) {
    return `${root.slice(0, -3)}USDT`;
  }
  return `${root}USDT`;
}

export function mapSymbolToYahooTicker(symbol: string, market: MarketType): string {
  const root = normalizeSymbolRoot(symbol);
  const mapped = YAHOO_INDEX_COMMODITY_MAP[root];
  if (mapped) return mapped;

  if (market === "crypto" || /^(BTC|ETH|SOL|XRP|DOGE|ADA|BNB|AVAX)/.test(root)) {
    const base = root.replace(/(USDT|USDC|USD)$/, "");
    return base ? `${base}-USD` : `${root}-USD`;
  }

  if (market === "forex" && /^[A-Z]{6}$/.test(root)) {
    return `${root}=X`;
  }

  if (/^(EUR|GBP|USD|AUD|NZD|CAD|CHF|JPY){2}$/.test(root)) {
    return `${root}=X`;
  }

  return root;
}

export function buildTradingViewUrl(symbol: string, market: MarketType): string {
  const root = normalizeSymbolRoot(symbol);
  if (market === "crypto") {
    return `https://www.tradingview.com/chart/?symbol=BINANCE:${encodeURIComponent(mapSymbolToBinancePair(root))}`;
  }
  if (market === "forex" && /^[A-Z]{6}$/.test(root)) {
    return `https://www.tradingview.com/chart/?symbol=FX:${encodeURIComponent(root)}`;
  }
  return `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(root)}`;
}
