import type { MarketType, TradeSide } from "@/types/database";
import {
  calculateMultiAssetGrossPnl,
  calculateMultiAssetRisk,
} from "@/lib/metrics/instruments";

export type TradeOutcome = "win" | "loss" | "breakeven";

export function calculateGrossPnl(params: {
  side: TradeSide;
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  symbol?: string;
  market?: MarketType;
  contractSizeOverride?: number | null;
}): number {
  if (params.symbol && params.market) {
    return calculateMultiAssetGrossPnl({
      symbol: params.symbol,
      market: params.market,
      side: params.side,
      entryPrice: params.entryPrice,
      exitPrice: params.exitPrice,
      quantity: params.quantity,
      contractSizeOverride: params.contractSizeOverride,
    }).grossPnl;
  }
  const diff = params.side === "long" ? params.exitPrice - params.entryPrice : params.entryPrice - params.exitPrice;
  return Number((diff * params.quantity).toFixed(2));
}

export function calculateNetPnl(grossPnl: number, fees = 0): number {
  return Number((grossPnl - fees).toFixed(2));
}

export function calculateRiskPerTrade(params: {
  entryPrice: number;
  stopLoss: number | null | undefined;
  quantity: number;
  symbol?: string;
  market?: MarketType;
  contractSizeOverride?: number | null;
}): number | null {
  if (params.stopLoss === null || params.stopLoss === undefined || Number.isNaN(params.stopLoss)) return null;
  if (params.symbol && params.market) {
    return calculateMultiAssetRisk({
      symbol: params.symbol,
      market: params.market,
      entryPrice: params.entryPrice,
      stopLoss: params.stopLoss,
      quantity: params.quantity,
      contractSizeOverride: params.contractSizeOverride,
    }).riskAmount;
  }
  const risk = Math.abs(params.entryPrice - params.stopLoss) * params.quantity;
  return risk > 0 ? Number(risk.toFixed(2)) : null;
}

export function calculateRMultiple(netPnl: number, riskPerTrade: number | null): number | null {
  if (riskPerTrade === null || riskPerTrade <= 0) return null;
  return Number((netPnl / riskPerTrade).toFixed(2));
}

export function calculatePlannedRR(params: {
  entryPrice: number;
  stopLoss: number | null | undefined;
  takeProfit: number | null | undefined;
}): number | null {
  const { entryPrice, stopLoss, takeProfit } = params;
  if (stopLoss == null || takeProfit == null) return null;
  const risk = Math.abs(entryPrice - stopLoss);
  const reward = Math.abs(takeProfit - entryPrice);
  if (risk <= 0 || reward <= 0) return null;
  return Number((reward / risk).toFixed(2));
}

export function getTradeOutcome(netPnl: number): TradeOutcome {
  if (netPnl > 0) return "win";
  if (netPnl < 0) return "loss";
  return "breakeven";
}

export function isStopLossOnWrongSide(
  side: TradeSide,
  entryPrice: number,
  stopLoss: number | null | undefined
): boolean {
  if (stopLoss === null || stopLoss === undefined || Number.isNaN(stopLoss)) return false;
  if (side === "long") return stopLoss >= entryPrice;
  return stopLoss <= entryPrice;
}
