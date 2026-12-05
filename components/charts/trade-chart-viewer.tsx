"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  LineStyle,
  type IChartApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { CandlestickChart, ExternalLink, Loader2 } from "lucide-react";
import {
  buildTradingViewUrl,
  chooseDefaultTimeframe,
  type CandleSource,
  type ChartTimeframe,
  type OhlcCandle,
} from "@/lib/charts/candle-helpers";
import { cn } from "@/lib/utils/cn";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Trade } from "@/types/database";

const TIMEFRAMES: ChartTimeframe[] = ["5m", "15m", "1h", "4h", "1d"];

const SOURCE_LABELS: Record<CandleSource, string> = {
  metaapi: "MT5 Broker",
  binance: "Binance",
  yahoo: "Yahoo Finance",
};

function findNearestCandleTime(candles: OhlcCandle[], isoTime: string): UTCTimestamp | null {
  if (candles.length === 0) return null;
  const target = Math.floor(new Date(isoTime).getTime() / 1000);
  let best = candles[0]!;
  let bestDiff = Math.abs(best.time - target);
  for (const c of candles) {
    const diff = Math.abs(c.time - target);
    if (diff < bestDiff) {
      best = c;
      bestDiff = diff;
    }
  }
  return best.time as UTCTimestamp;
}

export function TradeChartViewer({
  trade,
  compact = false,
}: {
  trade: Pick<
    Trade,
    "id" | "symbol" | "market" | "side" | "entry_price" | "exit_price" | "stop_loss" | "take_profit" | "opened_at" | "closed_at"
  >;
  compact?: boolean;
}) {
  const [timeframe, setTimeframe] = useState<ChartTimeframe>(() =>
    chooseDefaultTimeframe(trade.opened_at, trade.closed_at)
  );
  const [candles, setCandles] = useState<OhlcCandle[]>([]);
  const [source, setSource] = useState<CandleSource | null>(null);
  const [providerSymbol, setProviderSymbol] = useState<string>("");
  const [effectiveTf, setEffectiveTf] = useState<ChartTimeframe>(timeframe);
  const [note, setNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTimeframe(chooseDefaultTimeframe(trade.opened_at, trade.closed_at));
  }, [trade.id, trade.opened_at, trade.closed_at]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetch(`/api/charts/candles?tradeId=${encodeURIComponent(trade.id)}&tf=${timeframe}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load chart candles");
        setCandles(Array.isArray(data.candles) ? data.candles : []);
        setSource(data.source ?? null);
        setProviderSymbol(data.providerSymbol ?? trade.symbol);
        setEffectiveTf(data.timeframe ?? timeframe);
        setNote(data.note ?? null);
      })
      .catch((err) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not fetch price chart data");
        setCandles([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [trade.id, trade.symbol, timeframe]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

    const chartHeight = compact ? 250 : 360;
    const chart: IChartApi = createChart(el, {
      width: el.clientWidth,
      height: chartHeight,
      layout: {
        background: { type: ColorType.Solid, color: "#0B0E14" },
        textColor: "#8D98AF",
      },
      grid: {
        vertLines: { color: "#1A2030" },
        horzLines: { color: "#1A2030" },
      },
      rightPriceScale: {
        borderColor: "#242C3D",
      },
      timeScale: {
        borderColor: "#242C3D",
        timeVisible: true,
        secondsVisible: false,
      },
      crosshair: {
        vertLine: { color: "#4F8CFF", width: 1, style: LineStyle.Dashed },
        horzLine: { color: "#4F8CFF", width: 1, style: LineStyle.Dashed },
      },
    });

    const precision = trade.entry_price < 10 ? 5 : trade.entry_price < 500 ? 2 : 2;
    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#22C58B",
      downColor: "#F0566A",
      borderVisible: false,
      wickUpColor: "#22C58B",
      wickDownColor: "#F0566A",
      priceFormat: {
        type: "price",
        precision,
        minMove: Number((1 / 10 ** precision).toFixed(precision)),
      },
    });

    series.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    // Draw Entry, Exit, Stop Loss, and Take Profit horizontal price lines
    series.createPriceLine({
      price: Number(trade.entry_price),
      color: "#4F8CFF",
      lineWidth: 2,
      lineStyle: LineStyle.Solid,
      axisLabelVisible: true,
      title: `Entry ${trade.entry_price}`,
    });

    if (trade.exit_price !== null && trade.exit_price !== undefined) {
      series.createPriceLine({
        price: Number(trade.exit_price),
        color: "#A78BFA",
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `Exit ${trade.exit_price}`,
      });
    }

    if (trade.stop_loss !== null && trade.stop_loss !== undefined && trade.stop_loss > 0) {
      series.createPriceLine({
        price: Number(trade.stop_loss),
        color: "#F0566A",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: `SL ${trade.stop_loss}`,
      });
    }

    if (trade.take_profit !== null && trade.take_profit !== undefined && trade.take_profit > 0) {
      series.createPriceLine({
        price: Number(trade.take_profit),
        color: "#22C58B",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: `TP ${trade.take_profit}`,
      });
    }

    // Place Entry and Exit arrows on the closest bars
    const markers: SeriesMarker<Time>[] = [];
    const entryBar = findNearestCandleTime(candles, trade.opened_at);
    if (entryBar) {
      markers.push({
        time: entryBar,
        position: trade.side === "long" ? "belowBar" : "aboveBar",
        color: "#4F8CFF",
        shape: trade.side === "long" ? "arrowUp" : "arrowDown",
        text: trade.side === "long" ? "BUY" : "SELL",
      });
    }
    if (trade.closed_at && trade.exit_price !== null) {
      const exitBar = findNearestCandleTime(candles, trade.closed_at);
      if (exitBar) {
        markers.push({
          time: exitBar,
          position: trade.side === "long" ? "aboveBar" : "belowBar",
          color: "#A78BFA",
          shape: trade.side === "long" ? "arrowDown" : "arrowUp",
          text: "EXIT",
        });
      }
    }
    markers.sort((a, b) => Number(a.time) - Number(b.time));
    createSeriesMarkers(series, markers);

    chart.timeScale().fitContent();

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        chart.applyOptions({ width: Math.floor(entry.contentRect.width) });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [candles, compact, trade.closed_at, trade.entry_price, trade.exit_price, trade.opened_at, trade.side, trade.stop_loss, trade.take_profit]);

  const tvUrl = buildTradingViewUrl(trade.symbol, trade.market);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <CandlestickChart className="h-4 w-4 text-accent" />
            Price Chart · {trade.symbol}
            {source && candles.length > 0 && (
              <span className="rounded bg-elevated px-2 py-0.5 font-mono text-[10px] font-normal text-text-secondary">
                {SOURCE_LABELS[source]} · {providerSymbol} ({effectiveTf})
              </span>
            )}
          </CardTitle>
          {note && <CardDescription className="text-xs">{note}</CardDescription>}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={cn(
                "rounded border px-2 py-1 font-mono text-[11px] transition-colors",
                timeframe === tf
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-border bg-bg text-text-secondary hover:text-text-primary"
              )}
            >
              {tf}
            </button>
          ))}
          <a
            href={tvUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded border border-border bg-bg px-2 py-1 text-[11px] text-text-secondary hover:text-text-primary"
          >
            TradingView
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </CardHeader>

      <CardContent className="pt-0">
        {loading ? (
          <div
            className={cn(
              "flex items-center justify-center gap-2 rounded-md border border-border bg-bg text-xs text-text-secondary",
              compact ? "h-[250px]" : "h-[360px]"
            )}
          >
            <Loader2 className="h-4 w-4 animate-spin text-accent" />
            Loading {trade.symbol} candles ({timeframe})...
          </div>
        ) : error || candles.length === 0 ? (
          <div
            className={cn(
              "flex flex-col items-center justify-center gap-2 rounded-md border border-border bg-bg px-4 text-center text-xs text-text-secondary",
              compact ? "h-[200px]" : "h-[260px]"
            )}
          >
            <p>{error ?? note ?? `No historical candles available for ${trade.symbol}.`}</p>
            <a
              href={tvUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-accent hover:underline"
            >
              Open {trade.symbol} in TradingView <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        ) : (
          <div ref={containerRef} className="w-full overflow-hidden rounded-md border border-border" />
        )}
      </CardContent>
    </Card>
  );
}
