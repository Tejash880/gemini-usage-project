"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Edit, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { formatDateTimeDisplay, formatRMultiple, formatSignedPnl, getPnlColorClass } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { TradeChartViewer } from "@/components/charts/trade-chart-viewer";
import { WidgetErrorBoundary } from "@/components/ui/error-boundary";
import { Button } from "@/components/ui/button";
import type { Trade, TradeAiReview } from "@/types/database";

interface TradeDetailDrawerProps {
  trade: Trade | null;
  currency: string;
  timezone?: string;
  onClose: () => void;
  onReviewUpdated: (tradeId: string, review: TradeAiReview) => void;
}

export function TradeDetailDrawer({
  trade,
  currency,
  timezone = "UTC",
  onClose,
  onReviewUpdated,
}: TradeDetailDrawerProps) {
  const [loadingReview, setLoadingReview] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!trade) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (lightboxUrl) setLightboxUrl(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [trade, lightboxUrl, onClose]);

  if (!trade) return null;

  async function requestAiReview() {
    if (!trade) return;
    setLoadingReview(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const res = await fetch("/api/ai/review-trade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tradeId: trade.id }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Could not generate review.");
        return;
      }
      onReviewUpdated(trade.id, data.review);
      toast.success("AI trade review generated.");
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        toast.error("AI review timed out after 45s. Click Review Trade to retry.");
      } else {
        toast.error("Network error while requesting AI review.");
      }
    } finally {
      clearTimeout(timer);
      setLoadingReview(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65" onClick={onClose}>
      <div
        role="dialog"
        aria-label={`Trade details for ${trade.symbol}`}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l border-border bg-surface p-6"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-mono text-xl font-semibold">{trade.symbol}</h2>
              <span
                className={cn(
                  "rounded px-2 py-0.5 text-xs font-medium uppercase",
                  trade.side === "long" ? "bg-profit/15 text-profit" : "bg-loss/15 text-loss"
                )}
              >
                {trade.side}
              </span>
              <span className="rounded bg-elevated px-2 py-0.5 text-xs capitalize text-text-secondary">
                {trade.market}
              </span>
            </div>
            <p className="mt-1 text-xs text-text-secondary">
              Opened {formatDateTimeDisplay(trade.opened_at, timezone)}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <Button asChild variant="ghost" size="icon">
              <Link href={`/trades/${trade.id}`} aria-label="Edit trade">
                <Edit className="h-4 w-4" />
              </Link>
            </Button>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close drawer">
              <X className="h-5 w-5" />
            </Button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-md border border-border bg-bg p-3">
            <div className="text-xs text-text-secondary">Net P&amp;L</div>
            <div className={cn("font-mono text-lg font-semibold tabular-nums", getPnlColorClass(trade.pnl))}>
              {formatSignedPnl(trade.pnl, currency)}
            </div>
          </div>
          <div className="rounded-md border border-border bg-bg p-3">
            <div className="text-xs text-text-secondary">R-Multiple</div>
            <div className={cn("font-mono text-lg font-semibold tabular-nums", getPnlColorClass(trade.r_multiple))}>
              {formatRMultiple(trade.r_multiple)}
            </div>
          </div>
          <div className="rounded-md border border-border bg-bg p-3 font-mono text-xs tabular-nums">
            <div className="font-sans text-text-secondary">Entry / Exit</div>
            <div className="mt-1 text-text-primary">
              {trade.entry_price} → {trade.exit_price ?? "Open"}
            </div>
          </div>
          <div className="rounded-md border border-border bg-bg p-3 font-mono text-xs tabular-nums">
            <div className="font-sans text-text-secondary">Qty / Fees</div>
            <div className="mt-1 text-text-primary">
              {trade.quantity} · Fee {trade.fees}
            </div>
          </div>
          <div className="col-span-2 rounded-md border border-border bg-bg p-3 font-mono text-xs tabular-nums">
            <div className="font-sans text-text-secondary">Stop Loss / Take Profit</div>
            <div className="mt-1 text-text-primary">
              SL {trade.stop_loss ?? "None"} · TP {trade.take_profit ?? "None"}
            </div>
          </div>
        </div>

        <div className="mt-5">
          <WidgetErrorBoundary label="Price Chart">
            <TradeChartViewer trade={trade} compact />
          </WidgetErrorBoundary>
        </div>

        {trade.tags && trade.tags.length > 0 && (
          <div className="mt-5 flex flex-wrap gap-1.5">
            {trade.tags.map((t) => (
              <span key={t.id} className="rounded-full border border-border bg-elevated px-2.5 py-1 text-xs">
                {t.name}
              </span>
            ))}
          </div>
        )}

        {trade.notes && (
          <div className="mt-5 space-y-1">
            <div className="text-xs font-medium uppercase tracking-wider text-text-secondary">Notes</div>
            <p className="whitespace-pre-wrap rounded-md border border-border bg-bg p-3 text-sm">{trade.notes}</p>
          </div>
        )}

        {trade.lessons && (
          <div className="mt-4 space-y-1">
            <div className="text-xs font-medium uppercase tracking-wider text-text-secondary">Lessons</div>
            <p className="whitespace-pre-wrap rounded-md border border-border bg-bg p-3 text-sm">{trade.lessons}</p>
          </div>
        )}

        {trade.images && trade.images.some((img) => img.signed_url) && (
          <div className="mt-5 space-y-2">
            <div className="text-xs font-medium uppercase tracking-wider text-text-secondary">Chart Screenshots</div>
            <div className="grid grid-cols-2 gap-2">
              {trade.images.map((img) =>
                img.signed_url ? (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setLightboxUrl(img.signed_url!)}
                    className="overflow-hidden rounded-md border border-border hover:border-accent"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img.signed_url} alt={img.caption ?? `${trade.symbol} chart`} className="h-28 w-full object-cover" />
                  </button>
                ) : null
              )}
            </div>
          </div>
        )}

        {/* AI Review Section */}
        <div className="mt-6 rounded-lg border border-border bg-elevated/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Bot className="h-4 w-4 text-accent" />
              AI Process Review
            </div>
            <Button size="sm" variant="secondary" onClick={requestAiReview} disabled={loadingReview}>
              <Sparkles className="h-3.5 w-3.5" />
              {loadingReview ? "Analyzing..." : trade.ai_review ? "Re-run" : "Review Trade"}
            </Button>
          </div>

          {trade.ai_review ? (
            <div className="mt-3 space-y-3 text-sm">
              <div className="flex items-center justify-between rounded bg-bg px-3 py-2">
                <span className="text-xs text-text-secondary">Process Quality Score</span>
                <span className="font-mono text-base font-semibold text-accent tabular-nums">
                  {trade.ai_review.score}/10
                </span>
              </div>
              <p className="text-text-primary">{trade.ai_review.summary}</p>
              <div>
                <div className="text-xs font-medium text-profit">What went well</div>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-text-secondary">
                  {trade.ai_review.what_went_well.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
              <div>
                <div className="text-xs font-medium text-warning">What to improve</div>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-text-secondary">
                  {trade.ai_review.what_to_improve.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
              <div className="text-xs text-text-secondary">
                <strong className="text-text-primary">Risk:</strong> {trade.ai_review.risk_assessment}
              </div>
              <div className="text-xs text-text-secondary">
                <strong className="text-text-primary">Mindset:</strong> {trade.ai_review.emotion_notes}
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-text-secondary">
              Get specific coaching on your risk, discipline, and execution process for this trade.
            </p>
          )}
        </div>
      </div>

      {lightboxUrl && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4" onClick={() => setLightboxUrl(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightboxUrl} alt="Trade chart full preview" className="max-h-[90vh] max-w-[90vw] rounded-lg object-contain" />
        </div>
      )}
    </div>
  );
}
