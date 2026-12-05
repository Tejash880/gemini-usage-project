import { getInstrumentSpec } from "@/lib/metrics/instruments";
import type { MarketType } from "@/types/database";

export interface LotSizingInput {
  accountBalance: number;
  riskPct: number;
  symbol: string;
  market: MarketType;
  entryPrice: number;
  stopLoss: number;
  takeProfit?: number | null;
}

export interface LotSizingResult {
  valid: boolean;
  recommendedQuantity: number;
  unitLabel: string;
  dollarRiskTarget: number;
  actualDollarRisk: number;
  stopDistancePrice: number;
  stopDistancePips: number;
  plannedRR: number | null;
}

export function calculateRecommendedPositionSize(input: LotSizingInput): LotSizingResult {
  const balance = Number(input.accountBalance) || 0;
  const riskPct = Number(input.riskPct) || 0;
  const entry = Number(input.entryPrice) || 0;
  const stop = Number(input.stopLoss) || 0;
  const tp = input.takeProfit && Number(input.takeProfit) > 0 ? Number(input.takeProfit) : null;
  const spec = getInstrumentSpec(input.symbol || "EURUSD", input.market);

  const stopDistancePrice = Math.abs(entry - stop);
  const stopDistancePips = spec.pipSize > 0 ? stopDistancePrice / spec.pipSize : stopDistancePrice;
  const dollarRiskTarget = Number(((balance * riskPct) / 100).toFixed(2));

  if (balance <= 0 || riskPct <= 0 || entry <= 0 || stop <= 0 || stopDistancePrice <= 0) {
    return {
      valid: false,
      recommendedQuantity: 0,
      unitLabel: spec.unitLabel,
      dollarRiskTarget,
      actualDollarRisk: 0,
      stopDistancePrice: Number(stopDistancePrice.toFixed(5)),
      stopDistancePips: Number(stopDistancePips.toFixed(1)),
      plannedRR: null,
    };
  }

  let riskPerOneUnit = stopDistancePrice * spec.contractSize;
  if (spec.isJpyQuote && entry > 0) {
    riskPerOneUnit = riskPerOneUnit / entry;
  }

  const rawQty = riskPerOneUnit > 0 ? dollarRiskTarget / riskPerOneUnit : 0;
  const step = spec.unitLabel === "lots" ? 0.01 : spec.market === "stocks" || spec.market === "futures" ? 1 : 0.001;
  const rounded =
    step >= 1
      ? Math.max(1, Math.floor(rawQty + 1e-9))
      : Math.max(step, Number((Math.floor(rawQty / step + 1e-9) * step).toFixed(step === 0.01 ? 2 : 3)));

  const actualDollarRisk = Number((rounded * riskPerOneUnit).toFixed(2));
  const plannedRR = tp !== null && stopDistancePrice > 0 ? Number((Math.abs(tp - entry) / stopDistancePrice).toFixed(2)) : null;

  return {
    valid: true,
    recommendedQuantity: rounded,
    unitLabel: spec.unitLabel,
    dollarRiskTarget,
    actualDollarRisk,
    stopDistancePrice: Number(stopDistancePrice.toFixed(5)),
    stopDistancePips: Number(stopDistancePips.toFixed(1)),
    plannedRR,
  };
}
