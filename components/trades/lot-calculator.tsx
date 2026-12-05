"use client";

import { useMemo, useState } from "react";
import { Calculator, ChevronDown, ChevronUp } from "lucide-react";
import { calculateRecommendedPositionSize } from "@/lib/metrics/lot-sizing";
import { formatCurrency } from "@/lib/utils/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { MarketType } from "@/types/database";

export function LotCalculator({
  symbol,
  market,
  entryPrice,
  stopLoss,
  takeProfit,
  defaultBalance = 10000,
  currency = "USD",
  onApplyQuantity,
}: {
  symbol: string;
  market: MarketType;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  defaultBalance?: number;
  currency?: string;
  onApplyQuantity: (qty: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [balance, setBalance] = useState(defaultBalance > 0 ? defaultBalance : 10000);
  const [riskPct, setRiskPct] = useState(1);

  const result = useMemo(
    () =>
      calculateRecommendedPositionSize({
        accountBalance: balance,
        riskPct,
        symbol,
        market,
        entryPrice,
        stopLoss: stopLoss ?? 0,
        takeProfit,
      }),
    [balance, riskPct, symbol, market, entryPrice, stopLoss, takeProfit]
  );

  return (
    <Card className="border-border bg-surface/70">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium hover:bg-elevated/40"
      >
        <span className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-accent" />
          Position Size &amp; Lot Calculator
          {result.valid && (
            <span className="rounded bg-accent/15 px-2 py-0.5 font-mono text-xs text-accent">
              {result.recommendedQuantity} {result.unitLabel} ({riskPct}% risk)
            </span>
          )}
        </span>
        {open ? <ChevronUp className="h-4 w-4 text-text-secondary" /> : <ChevronDown className="h-4 w-4 text-text-secondary" />}
      </button>

      {open && (
        <CardContent className="border-t border-border p-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="calcBalance" className="text-xs">Account Equity</Label>
              <Input
                id="calcBalance"
                type="number"
                step="any"
                value={balance}
                onChange={(e) => setBalance(Number(e.target.value) || 0)}
                className="h-9 font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="calcRiskPct" className="text-xs">Risk %</Label>
              <Input
                id="calcRiskPct"
                type="number"
                step="0.1"
                min="0.1"
                max="10"
                value={riskPct}
                onChange={(e) => setRiskPct(Number(e.target.value) || 0)}
                className="h-9 font-mono text-xs"
              />
            </div>
            <div className="rounded-md border border-border bg-bg p-2.5">
              <div className="text-[11px] text-text-secondary">Stop Distance</div>
              <div className="font-mono text-xs font-semibold tabular-nums">
                {result.stopDistancePrice > 0 ? `${result.stopDistancePips} pips` : "Enter Entry & SL"}
              </div>
            </div>
            <div className="rounded-md border border-border bg-bg p-2.5">
              <div className="text-[11px] text-text-secondary">Target Dollar Risk</div>
              <div className="font-mono text-xs font-semibold tabular-nums text-accent">
                {formatCurrency(result.dollarRiskTarget, currency)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-elevated/40 px-3.5 py-2.5">
            {result.valid ? (
              <div className="text-xs space-x-3">
                <span>
                  Recommended:{" "}
                  <strong className="font-mono text-sm text-text-primary">
                    {result.recommendedQuantity} {result.unitLabel}
                  </strong>
                </span>
                <span className="text-text-secondary">
                  Est. Risk: <span className="font-mono text-text-primary">{formatCurrency(result.actualDollarRisk, currency)}</span>
                </span>
                {result.plannedRR !== null && (
                  <span className="text-profit font-mono">Planned R:R 1:{result.plannedRR}</span>
                )}
              </div>
            ) : (
              <span className="text-xs text-text-secondary">
                Fill Entry Price and Stop Loss above to calculate exact position size.
              </span>
            )}
            <Button
              type="button"
              size="sm"
              disabled={!result.valid}
              onClick={() => onApplyQuantity(result.recommendedQuantity)}
            >
              Apply Size
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  );
}
