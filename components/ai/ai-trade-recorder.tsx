"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, FileUp, Loader2, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatRMultiple, formatSignedPnl, getPnlColorClass } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import type { ExtractedTradeDraft } from "@/lib/ai/extract-trades";

export interface RecorderConnectionOption {
  id: string;
  label: string;
  platform: string;
}

export function AiTradeRecorder({
  connections = [],
  defaultConnectionId = "",
  currency = "USD",
  onApplySingleToForm,
  onSaved,
  compact = false,
}: {
  connections?: RecorderConnectionOption[];
  defaultConnectionId?: string;
  currency?: string;
  onApplySingleToForm?: (draft: ExtractedTradeDraft) => void;
  onSaved?: (count: number) => void;
  compact?: boolean;
}) {
  const router = useRouter();
  const [rawText, setRawText] = useState("");
  const [connectionId, setConnectionId] = useState(defaultConnectionId);
  const [extracting, setExtracting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ExtractedTradeDraft[]>([]);

  async function handleFileLoad(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      const msg = "Statement file exceeds 2 MB limit.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }
    const content = await file.text();
    setErrorMessage(null);
    setRawText(content.slice(0, 49_000));
    toast.success(`Loaded ${file.name}. Click "Extract with AI" to parse trades.`);
    e.target.value = "";
  }

  async function handleExtract() {
    const text = rawText.trim();
    if (text.length < 3 || extracting) return;
    setExtracting(true);
    setErrorMessage(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const res = await fetch("/api/ai/extract-trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? "Could not extract trades from that text.";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }
      const list = Array.isArray(data.trades) ? (data.trades as ExtractedTradeDraft[]) : [];
      setDrafts(list);
      toast.success(`AI extracted ${list.length} trade${list.length === 1 ? "" : "s"}. Review and record below.`);
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        const msg = "AI extraction timed out after 45s. Try pasting fewer rows.";
        setErrorMessage(msg);
        toast.error(msg);
      } else {
        const msg = "Network error while extracting trades.";
        setErrorMessage(msg);
        toast.error(msg);
      }
    } finally {
      clearTimeout(timer);
      setExtracting(false);
    }
  }

  async function handleRecordAll() {
    if (drafts.length === 0 || recording) return;
    setRecording(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/ai/record-trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trades: drafts,
          connectionId: connectionId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? "Failed to record trades.";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }
      toast.success(`Recorded ${data.imported} trade(s) into your EdgeLog account.`);
      const savedCount = Number(data.imported ?? drafts.length);
      setDrafts([]);
      setRawText("");
      onSaved?.(savedCount);
      router.refresh();
    } catch {
      const msg = "Network error while saving trades.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setRecording(false);
    }
  }

  return (
    <Card className={cn("border-accent/30 bg-surface", compact && "bg-elevated/30")}>
      <CardHeader className={cn(compact && "pb-3")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-accent" />
              AI Trade Data Extractor
            </CardTitle>
            <CardDescription className="text-xs">
              Paste vague trade notes, copied MT5 history rows, or upload an MT5 `.html` report — EdgeLog AI will structure and record them to your account.
            </CardDescription>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-bg px-2.5 py-1.5 text-xs font-medium hover:border-accent">
            <FileUp className="h-3.5 w-3.5 text-accent" />
            Upload MT5 HTML / TXT
            <input type="file" accept=".html,.htm,.txt,.csv,.log" className="hidden" onChange={handleFileLoad} />
          </label>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {connections.length > 0 && (
          <div className="space-y-1">
            <Label htmlFor="ai-target-account" className="text-xs">Target Account (Optional)</Label>
            <select
              id="ai-target-account"
              value={connectionId}
              onChange={(e) => setConnectionId(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-bg px-3 text-xs text-text-primary sm:max-w-xs"
            >
              <option value="">General / Manual Journal</option>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({c.platform.toUpperCase()})
                </option>
              ))}
            </select>
          </div>
        )}

        <textarea
          aria-label="Paste trade data or vague notes"
          rows={compact ? 3 : 5}
          placeholder={`Examples:\n• "Long 0.2 XAUUSD 2630 -> 2645 SL 2625 today, net +$298"\n• "Lost $45 buying EURUSD 1.0850 stopped 1.0835"\n• Or paste copied MetaTrader 5 Deals / History rows directly here`}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          className="w-full rounded-md border border-border bg-bg p-3 text-xs leading-relaxed text-text-primary placeholder:text-text-secondary/70 focus-visible:border-accent focus-visible:outline-none"
        />

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={extracting || rawText.trim().length < 3}
            onClick={handleExtract}
          >
            {extracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {extracting ? "Extracting trades..." : "Extract with AI"}
          </Button>
          {drafts.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={recording}
              onClick={handleRecordAll}
              className="border-profit/40 bg-profit/15 text-profit hover:bg-profit/25"
            >
              {recording ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              {recording ? "Recording..." : `Record ${drafts.length} Trade${drafts.length === 1 ? "" : "s"} to Account`}
            </Button>
          )}
          {drafts.length === 1 && onApplySingleToForm && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onApplySingleToForm(drafts[0]!)}
            >
              Fill Form Fields Instead
            </Button>
          )}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-md border border-loss/40 bg-loss/10 px-3 py-2 text-xs text-loss"
          >
            {errorMessage}
          </div>
        )}

        {drafts.length > 0 && (
          <div className="space-y-2 rounded-lg border border-border bg-bg p-3">
            <div className="text-xs font-medium text-text-secondary">
              Extracted Preview ({drafts.length} trade{drafts.length === 1 ? "" : "s"})
            </div>
            <div className="divide-y divide-border">
              {drafts.map((d, idx) => (
                <div key={`${d.external_id}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-text-primary">{d.symbol}</span>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-medium uppercase",
                        d.side === "long" ? "bg-profit/15 text-profit" : "bg-loss/15 text-loss"
                      )}
                    >
                      {d.side}
                    </span>
                    <span className="font-mono text-text-secondary tabular-nums">
                      Qty {d.quantity} · {d.entry_price}
                      {d.exit_price !== null ? ` -> ${d.exit_price}` : " (Open)"}
                    </span>
                    {d.stop_loss !== null && (
                      <span className="font-mono text-[11px] text-loss tabular-nums">SL {d.stop_loss}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={cn("font-mono font-semibold tabular-nums", getPnlColorClass(d.pnl))}>
                      {formatSignedPnl(d.pnl, currency)}
                    </span>
                    <span className="font-mono text-[11px] text-text-secondary tabular-nums">
                      {formatRMultiple(d.r_multiple)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove extracted ${d.symbol}`}
                      onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-text-secondary hover:text-loss"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
