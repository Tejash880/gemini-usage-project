import type { MarketType, TradeSide } from "@/types/database";

export interface InstrumentSpec {
  symbol: string;
  market: MarketType;
  contractSize: number; // Units per 1.0 lot/contract/share
  pipSize: number;      // Price increment for 1 pip/point/tick
  unitLabel: string;    // "lots", "contracts", "shares", "coins"
  quoteCurrency: string;
  isJpyQuote: boolean;
}

const FUTURES_SPECS: Record<string, { contractSize: number; pipSize: number }> = {
  ES: { contractSize: 50, pipSize: 0.25 },
  MES: { contractSize: 5, pipSize: 0.25 },
  NQ: { contractSize: 20, pipSize: 0.25 },
  MNQ: { contractSize: 2, pipSize: 0.25 },
  YM: { contractSize: 5, pipSize: 1 },
  MYM: { contractSize: 0.5, pipSize: 1 },
  RTY: { contractSize: 50, pipSize: 0.1 },
  M2K: { contractSize: 5, pipSize: 0.1 },
  GC: { contractSize: 100, pipSize: 0.1 },
  MGC: { contractSize: 10, pipSize: 0.1 },
  SI: { contractSize: 5000, pipSize: 0.005 },
  CL: { contractSize: 1000, pipSize: 0.01 },
  MCL: { contractSize: 100, pipSize: 0.01 },
  NG: { contractSize: 10000, pipSize: 0.001 },
  ZB: { contractSize: 1000, pipSize: 0.03125 },
  ZN: { contractSize: 1000, pipSize: 0.015625 },
  "6E": { contractSize: 125000, pipSize: 0.00005 },
  "6B": { contractSize: 62500, pipSize: 0.0001 },
  "6J": { contractSize: 12500000, pipSize: 0.0000005 },
};

const CFD_INDEX_SPECS: Record<string, { contractSize: number; pipSize: number }> = {
  US30: { contractSize: 1, pipSize: 1 },
  DJ30: { contractSize: 1, pipSize: 1 },
  NAS100: { contractSize: 1, pipSize: 1 },
  USTEC: { contractSize: 1, pipSize: 1 },
  NDX: { contractSize: 1, pipSize: 1 },
  SPX500: { contractSize: 1, pipSize: 1 },
  US500: { contractSize: 1, pipSize: 1 },
  GER40: { contractSize: 1, pipSize: 1 },
  DE40: { contractSize: 1, pipSize: 1 },
  UK100: { contractSize: 1, pipSize: 1 },
  JP225: { contractSize: 1, pipSize: 1 },
};

export function normalizeSymbolRoot(symbol: string): string {
  const clean = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  // Strip explicit broker suffixes (e.g., EURUSD.pro -> EURUSDPRO -> EURUSD)
  const withoutWordSuffix = clean.replace(/(RAW|PRO|ECN|MICRO|MINI)$/i, (match, _p1, _offset, full) =>
    full.length > 6 ? "" : match
  );
  // Only strip single-letter 'm' or 'c' broker suffix on 7-char FX/metal pairs (e.g., EURUSDm, XAUUSDc)
  // without corrupting crypto *USDC / *BTC pairs (e.g., BTCUSDC, SOLUSDC).
  if (/^(EUR|GBP|USD|JPY|AUD|NZD|CAD|CHF|XAU|XAG)[A-Z]{3}[MC]$/.test(withoutWordSuffix)) {
    return withoutWordSuffix.slice(0, 6);
  }
  return withoutWordSuffix;
}

export function getInstrumentSpec(
  symbol: string,
  market: MarketType,
  contractSizeOverride?: number | null
): InstrumentSpec {
  const clean = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const root = normalizeSymbolRoot(clean);

  // 1. Precious metals & energy CFDs (Gold, Silver, Oil)
  if (root.startsWith("XAU")) {
    return {
      symbol: clean,
      market: "forex",
      contractSize: contractSizeOverride ?? 100, // 1.00 lot = 100 troy oz ($10/pip at 0.10)
      pipSize: 0.1,
      unitLabel: "lots",
      quoteCurrency: "USD",
      isJpyQuote: false,
    };
  }
  if (root.startsWith("XAG")) {
    return {
      symbol: clean,
      market: "forex",
      contractSize: contractSizeOverride ?? 5000, // 1.00 lot = 5,000 oz
      pipSize: 0.01,
      unitLabel: "lots",
      quoteCurrency: "USD",
      isJpyQuote: false,
    };
  }
  if (root === "USOIL" || root === "UKOIL" || root === "WTI" || root === "BRENT") {
    return {
      symbol: clean,
      market: "forex",
      contractSize: contractSizeOverride ?? 1000,
      pipSize: 0.01,
      unitLabel: "lots",
      quoteCurrency: "USD",
      isJpyQuote: false,
    };
  }

  // 2. Index CFDs
  const cfdIndex = CFD_INDEX_SPECS[root];
  if (cfdIndex) {
    return {
      symbol: clean,
      market: market === "futures" ? "futures" : "forex",
      contractSize: contractSizeOverride ?? cfdIndex.contractSize,
      pipSize: cfdIndex.pipSize,
      unitLabel: "lots",
      quoteCurrency: "USD",
      isJpyQuote: false,
    };
  }

  // 3. Exchange-traded Futures (strip contract month/year like NQH26 or ESZ26)
  if (market === "futures") {
    const futRoot = root.replace(/[FGHJKMNQUVXZ]\d{1,2}$/, "");
    const spec = FUTURES_SPECS[futRoot] ?? FUTURES_SPECS[root];
    return {
      symbol: clean,
      market: "futures",
      contractSize: contractSizeOverride ?? spec?.contractSize ?? 1,
      pipSize: spec?.pipSize ?? 0.25,
      unitLabel: "contracts",
      quoteCurrency: "USD",
      isJpyQuote: false,
    };
  }

  // 4. Equity Options (100 shares per standard contract)
  if (market === "options") {
    return {
      symbol: clean,
      market: "options",
      contractSize: contractSizeOverride ?? 100,
      pipSize: 0.01,
      unitLabel: "contracts",
      quoteCurrency: "USD",
      isJpyQuote: false,
    };
  }

  // 5. Forex pairs (standard lot = 100,000 base currency units)
  if (market === "forex") {
    const isJpy = root.endsWith("JPY");
    const quoteCurrency = root.length >= 6 ? root.slice(3, 6) : "USD";
    return {
      symbol: clean,
      market: "forex",
      contractSize: contractSizeOverride ?? 100_000,
      pipSize: isJpy ? 0.01 : 0.0001,
      unitLabel: "lots",
      quoteCurrency,
      isJpyQuote: isJpy,
    };
  }

  // 6. Crypto
  if (market === "crypto") {
    return {
      symbol: clean,
      market: "crypto",
      contractSize: contractSizeOverride ?? 1,
      pipSize: 1,
      unitLabel: "coins",
      quoteCurrency: "USD",
      isJpyQuote: false,
    };
  }

  // 7. Stocks / Other
  return {
    symbol: clean,
    market,
    contractSize: contractSizeOverride ?? 1,
    pipSize: 0.01,
    unitLabel: "shares",
    quoteCurrency: "USD",
    isJpyQuote: false,
  };
}

/**
 * Computes signed pips / points / ticks gained or lost on a trade.
 */
export function calculatePips(params: {
  side: TradeSide;
  entryPrice: number;
  exitPrice: number;
  spec: InstrumentSpec;
}): number {
  const diff = params.side === "long" ? params.exitPrice - params.entryPrice : params.entryPrice - params.exitPrice;
  return Number((diff / params.spec.pipSize).toFixed(2));
}

/**
 * Computes USD conversion divisor/multiplier for non-USD quote FX pairs.
 * - XXXUSD (EURUSD, GBPUSD, XAUUSD): quote is USD -> factor = 1
 * - USDXXX (USDJPY, USDCAD, USDCHF): base is USD -> divide by exitPrice
 * - Cross pairs (EURGBP, EURJPY): use caller-provided quoteToAccountRate (defaults to 1, or 1/exitPrice if JPY)
 */
export function getQuoteConversionFactor(
  spec: InstrumentSpec,
  referencePrice: number,
  quoteToAccountRate?: number | null
): number {
  if (quoteToAccountRate && quoteToAccountRate > 0) return quoteToAccountRate;
  if (spec.market !== "forex") return 1;
  if (spec.quoteCurrency === "USD") return 1;
  if (spec.symbol.startsWith("USD") && referencePrice > 0) {
    return 1 / referencePrice;
  }
  if (spec.isJpyQuote && referencePrice > 0) {
    // Approximate JPY conversion when cross rate isn't supplied (~150 USDJPY fallback)
    return 1 / 150;
  }
  return 1;
}

/**
 * Computes pip value in account currency for the given lot/contract quantity.
 */
export function calculatePipValue(params: {
  quantity: number;
  spec: InstrumentSpec;
  referencePrice: number;
  quoteToAccountRate?: number | null;
}): number {
  const rawPipVal = params.spec.pipSize * params.spec.contractSize * params.quantity;
  const factor = getQuoteConversionFactor(params.spec, params.referencePrice, params.quoteToAccountRate);
  return Number((rawPipVal * factor).toFixed(4));
}

/**
 * Exact multi-asset Gross P&L accounting for lots, contract size, JPY/USD quote conversion, futures multipliers, and options 100x.
 */
export function calculateMultiAssetGrossPnl(params: {
  symbol: string;
  market: MarketType;
  side: TradeSide;
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  contractSizeOverride?: number | null;
  quoteToAccountRate?: number | null;
}): { grossPnl: number; pips: number; pipValue: number; spec: InstrumentSpec } {
  const spec = getInstrumentSpec(params.symbol, params.market, params.contractSizeOverride);
  const priceDiff =
    params.side === "long" ? params.exitPrice - params.entryPrice : params.entryPrice - params.exitPrice;
  const factor = getQuoteConversionFactor(spec, params.exitPrice, params.quoteToAccountRate);
  const grossPnl = Number((priceDiff * params.quantity * spec.contractSize * factor).toFixed(2));
  const pips = calculatePips({ side: params.side, entryPrice: params.entryPrice, exitPrice: params.exitPrice, spec });
  const pipValue = calculatePipValue({
    quantity: params.quantity,
    spec,
    referencePrice: params.exitPrice,
    quoteToAccountRate: params.quoteToAccountRate,
  });
  return { grossPnl, pips, pipValue, spec };
}

/**
 * Exact multi-asset Risk per trade in account currency.
 */
export function calculateMultiAssetRisk(params: {
  symbol: string;
  market: MarketType;
  entryPrice: number;
  stopLoss: number | null | undefined;
  quantity: number;
  contractSizeOverride?: number | null;
  quoteToAccountRate?: number | null;
}): { riskAmount: number | null; stopDistancePips: number | null } {
  if (params.stopLoss === null || params.stopLoss === undefined || Number.isNaN(params.stopLoss)) {
    return { riskAmount: null, stopDistancePips: null };
  }
  const spec = getInstrumentSpec(params.symbol, params.market, params.contractSizeOverride);
  const diff = Math.abs(params.entryPrice - params.stopLoss);
  if (diff <= 0) return { riskAmount: null, stopDistancePips: null };
  const factor = getQuoteConversionFactor(spec, params.entryPrice, params.quoteToAccountRate);
  const riskAmount = Number((diff * params.quantity * spec.contractSize * factor).toFixed(2));
  const stopDistancePips = Number((diff / spec.pipSize).toFixed(2));
  return { riskAmount: riskAmount > 0 ? riskAmount : null, stopDistancePips };
}

/**
 * Position size calculator: returns exact lots/contracts/shares to risk X% of account balance.
 */
export function calculateRecommendedPositionSize(params: {
  accountBalance: number;
  riskPercent: number;
  symbol: string;
  market: MarketType;
  entryPrice: number;
  stopLoss: number;
  contractSizeOverride?: number | null;
}): { recommendedQty: number; riskDollars: number; stopPips: number; unitLabel: string } | null {
  if (params.accountBalance <= 0 || params.riskPercent <= 0) return null;
  const spec = getInstrumentSpec(params.symbol, params.market, params.contractSizeOverride);
  const stopDiff = Math.abs(params.entryPrice - params.stopLoss);
  if (stopDiff <= 0) return null;
  const riskDollars = Number(((params.accountBalance * params.riskPercent) / 100).toFixed(2));
  const factor = getQuoteConversionFactor(spec, params.entryPrice);
  const riskPerUnit = stopDiff * spec.contractSize * factor;
  if (riskPerUnit <= 0) return null;
  const recommendedQty = Number((riskDollars / riskPerUnit).toFixed(spec.market === "forex" || spec.market === "crypto" ? 2 : 0));
  const stopPips = Number((stopDiff / spec.pipSize).toFixed(2));
  return { recommendedQty, riskDollars, stopPips, unitLabel: spec.unitLabel };
}
