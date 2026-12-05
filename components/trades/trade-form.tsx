"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, ImagePlus, Sparkles, Star, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { saveTradeAction } from "@/app/(app)/trades/actions";
import { tradeInputSchema, validateImageUpload } from "@/lib/validation/trade";
import {
  calculateGrossPnl,
  calculateNetPnl,
  calculateRiskPerTrade,
  calculateRMultiple,
  isStopLossOnWrongSide,
} from "@/lib/metrics/trade-math";
import { compressImageFile } from "@/lib/utils/image-compress";
import { createClient } from "@/lib/supabase/client";
import { PLAN_LIMITS } from "@/lib/plans/limits";
import { formatRMultiple, formatSignedPnl, getPnlColorClass } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { LotCalculator } from "@/components/trades/lot-calculator";
import { AiTradeRecorder, type RecorderConnectionOption } from "@/components/ai/ai-trade-recorder";
import type { ExtractedTradeDraft } from "@/lib/ai/extract-trades";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import type { MarketType, PlanType, Tag, Trade } from "@/types/database";

interface TradeFormProps {
  tags: Tag[];
  plan: PlanType;
  currency: string;
  userId: string;
  connections?: RecorderConnectionOption[];
  initialTrade?: Trade;
  startingBalance?: number;
  todayPnl?: number;
  currentLossStreak?: number;
}

function toDatetimeLocal(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function TradeForm({
  tags,
  plan,
  currency,
  userId,
  connections = [],
  initialTrade,
  startingBalance = 10000,
  todayPnl = 0,
  currentLossStreak = 0,
}: TradeFormProps) {
  const router = useRouter();
  const maxImages = PLAN_LIMITS[plan].screenshotsPerTrade;
  const [selectedTags, setSelectedTags] = useState<string[]>(
    initialTrade?.tags?.map((t) => t.id) ?? []
  );
  const [existingImages, setExistingImages] = useState(initialTrade?.images ?? []);
  const [pendingFiles, setPendingFiles] = useState<{ file: File; previewUrl: string }[]>([]);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [manualOverride, setManualOverride] = useState(Boolean(initialTrade?.pnl !== null && initialTrade?.pnl !== undefined && initialTrade?.status === "closed" && initialTrade?.source !== "manual"));

  const form = useForm({
    resolver: zodResolver(tradeInputSchema),
    defaultValues: {
      market: initialTrade?.market ?? "stocks",
      symbol: initialTrade?.symbol ?? "",
      side: initialTrade?.side ?? "long",
      status: initialTrade?.status ?? "closed",
      quantity: initialTrade?.quantity ?? 1,
      entry_price: initialTrade?.entry_price ?? 0,
      exit_price: initialTrade?.exit_price ?? "",
      stop_loss: initialTrade?.stop_loss ?? "",
      take_profit: initialTrade?.take_profit ?? "",
      fees: initialTrade?.fees ?? 0,
      manual_pnl_override: false,
      pnl: initialTrade?.pnl ?? "",
      opened_at: toDatetimeLocal(initialTrade?.opened_at),
      closed_at: initialTrade?.status === "open" ? "" : toDatetimeLocal(initialTrade?.closed_at),
      notes: initialTrade?.notes ?? "",
      lessons: initialTrade?.lessons ?? "",
      rating: initialTrade?.rating ?? 0,
      tag_ids: initialTrade?.tags?.map((t) => t.id) ?? [],
    },
  });

  const watched = form.watch();

  const previewMetrics = useMemo(() => {
    const qty = Number(watched.quantity);
    const entry = Number(watched.entry_price);
    const exit = watched.exit_price !== "" && watched.exit_price !== null ? Number(watched.exit_price) : null;
    const stop = watched.stop_loss !== "" && watched.stop_loss !== null ? Number(watched.stop_loss) : null;
    const fees = Number(watched.fees) || 0;
    const side = watched.side as "long" | "short";

    let pnl: number | null = null;
    if (manualOverride && watched.pnl !== "" && watched.pnl !== null) {
      pnl = Number(watched.pnl);
    } else if (watched.status === "closed" && exit !== null && qty > 0 && entry > 0) {
      pnl = calculateNetPnl(calculateGrossPnl({ symbol: String(watched.symbol || ''), market: watched.market as 'stocks' | 'forex' | 'crypto' | 'futures' | 'options' | 'other', side, entryPrice: entry, exitPrice: exit, quantity: qty }), fees);
    }

    const risk = entry > 0 && qty > 0 ? calculateRiskPerTrade({ symbol: String(watched.symbol || ''), market: watched.market as 'stocks' | 'forex' | 'crypto' | 'futures' | 'options' | 'other', entryPrice: entry, stopLoss: stop, quantity: qty }) : null;
    const rMultiple = pnl !== null ? calculateRMultiple(pnl, risk) : null;
    const stopWarn = entry > 0 ? isStopLossOnWrongSide(side, entry, stop) : false;

    return { pnl, rMultiple, stopWarn };
  }, [watched, manualOverride]);

  function toggleTag(id: string) {
    setSelectedTags((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    const remainingSlots = maxImages - pendingFiles.length - existingImages.length;
    if (files.length > remainingSlots) {
      toast.error(`Your ${plan} plan allows up to ${maxImages} screenshot(s) per trade.`);
    }

    for (const file of files.slice(0, Math.max(0, remainingSlots))) {
      const err = validateImageUpload(file);
      if (err) {
        toast.error(err);
        continue;
      }
      try {
        const compressed = await compressImageFile(file, 1600, 0.8);
        setPendingFiles((prev) => [
          ...prev,
          { file: compressed, previewUrl: URL.createObjectURL(compressed) },
        ]);
      } catch {
        toast.error(`Failed to process ${file.name}`);
      }
    }
    e.target.value = "";
  }

  async function removeExistingImage(imgId: string, storagePath: string) {
    const supabase = createClient();
    await supabase.storage.from("trade-images").remove([storagePath]);
    const { error } = await supabase.from("trade_images").delete().eq("id", imgId).eq("user_id", userId);
    if (error) {
      toast.error("Could not delete screenshot.");
      return;
    }
    setExistingImages((prev) => prev.filter((img) => img.id !== imgId));
    toast.success("Screenshot removed.");
  }

  async function uploadPendingImages(tradeId: string) {
    if (pendingFiles.length === 0) return;
    const supabase = createClient();
    for (const item of pendingFiles) {
      const path = `${userId}/${tradeId}/${Date.now()}-${item.file.name}`;
      const { error: uploadErr } = await supabase.storage
        .from("trade-images")
        .upload(path, item.file, { contentType: item.file.type });
      if (!uploadErr) {
        await supabase.from("trade_images").insert({
          trade_id: tradeId,
          user_id: userId,
          storage_path: path,
        });
      }
    }
  }

  async function handleSave(addAnother: boolean) {
    form.setValue("tag_ids", selectedTags);
    form.setValue("manual_pnl_override", manualOverride);
    const valid = await form.trigger();
    if (!valid) {
      toast.error("Please fix the highlighted fields.");
      return;
    }

    const values = form.getValues();
    const res = await saveTradeAction(
      { ...values, rating: Number(values.rating) > 0 ? Number(values.rating) : null },
      initialTrade?.id
    );

    if (!res.ok) {
      toast.error(res.error);
      return;
    }

    await uploadPendingImages(res.id);
    toast.success(initialTrade ? "Trade updated." : "Trade logged.");

    if (addAnother) {
      form.reset({
        ...values,
        symbol: "",
        entry_price: 0,
        exit_price: "",
        stop_loss: "",
        take_profit: "",
        pnl: "",
        notes: "",
        lessons: "",
        rating: 0,
      });
      setPendingFiles([]);
      setManualOverride(false);
    } else {
      router.push("/trades");
      router.refresh();
    }
  }

  const groupedTags = {
    strategy: tags.filter((t) => t.kind === "strategy"),
    emotion: tags.filter((t) => t.kind === "emotion"),
    mistake: tags.filter((t) => t.kind === "mistake"),
  };

  function applyExtractedDraft(draft: ExtractedTradeDraft) {
    form.setValue("market", draft.market);
    form.setValue("symbol", draft.symbol);
    form.setValue("side", draft.side);
    form.setValue("status", draft.status);
    form.setValue("quantity", draft.quantity);
    form.setValue("entry_price", draft.entry_price);
    form.setValue("exit_price", draft.exit_price ?? "");
    form.setValue("stop_loss", draft.stop_loss ?? "");
    form.setValue("take_profit", draft.take_profit ?? "");
    form.setValue("fees", draft.fees ?? 0);
    if (draft.pnl !== null && draft.exit_price === null) {
      setManualOverride(true);
      form.setValue("manual_pnl_override", true);
      form.setValue("pnl", draft.pnl);
    }
    form.setValue("opened_at", toDatetimeLocal(draft.opened_at));
    form.setValue("closed_at", draft.status === "open" ? "" : toDatetimeLocal(draft.closed_at ?? draft.opened_at));
    if (draft.notes) form.setValue("notes", draft.notes);
    toast.success(`Populated form with AI-extracted ${draft.symbol} trade.`);
  }

  return (
    <div className="space-y-6">
      {!initialTrade && (
        <AiTradeRecorder
          connections={connections}
          currency={currency}
          compact
          onApplySingleToForm={applyExtractedDraft}
        />
      )}
      {/* Live Calculated Preview Bar */}
      <Card className="border-accent/30 bg-elevated/60">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="flex items-center gap-6">
            <div>
              <div className="text-xs text-text-secondary">Estimated Net P&L</div>
              <div className={cn("font-mono text-xl font-semibold tabular-nums", getPnlColorClass(previewMetrics.pnl))}>
                {formatSignedPnl(previewMetrics.pnl, currency)}
              </div>
            </div>
            <div>
              <div className="text-xs text-text-secondary">R-Multiple</div>
              <div className={cn("font-mono text-xl font-semibold tabular-nums", getPnlColorClass(previewMetrics.rMultiple))}>
                {formatRMultiple(previewMetrics.rMultiple)}
              </div>
            </div>
          </div>
          {manualOverride && (
            <span className="rounded-full border border-warning/40 bg-warning/15 px-3 py-1 text-xs font-medium text-warning">
              Manual P&L override active
            </span>
          )}
        </CardContent>
      </Card>

      {previewMetrics.stopWarn && (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Stop loss is on the opposite side of entry for a {watched.side} trade. You can still save, but check your levels.
        </div>
      )}

      {(currentLossStreak >= 2 || (startingBalance > 0 && todayPnl <= -startingBalance * 0.03)) && (
        <div role="status" className="flex items-center gap-2 rounded-md border border-loss/40 bg-loss/10 px-4 py-3 text-sm text-loss">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            <strong>Tilt Guard Alert:</strong>{" "}
            {currentLossStreak >= 2 ? `You are on a ${currentLossStreak}-trade loss streak. ` : ""}
            {startingBalance > 0 && todayPnl <= -startingBalance * 0.03
              ? `Today's realized P&L (${formatSignedPnl(todayPnl, currency)}) is below -3% of starting balance. Consider sizing down or pausing.`
              : "Verify risk size before entering another position."}
          </span>
        </div>
      )}

      <LotCalculator
        symbol={String(watched.symbol || "EURUSD")}
        market={(watched.market as MarketType) || "forex"}
        entryPrice={Number(watched.entry_price) || 0}
        stopLoss={watched.stop_loss !== "" && watched.stop_loss !== null ? Number(watched.stop_loss) : null}
        takeProfit={watched.take_profit !== "" && watched.take_profit !== null ? Number(watched.take_profit) : null}
        defaultBalance={startingBalance > 0 ? startingBalance : 10000}
        currency={currency}
        onApplyQuantity={(qty) => {
          form.setValue("quantity", qty);
          toast.success(`Applied ${qty} to position size.`);
        }}
      />

      <Card>
        <CardContent className="space-y-5 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="market">Market</Label>
              <Select id="market" {...form.register("market")}>
                <option value="stocks">Stocks</option>
                <option value="forex">Forex</option>
                <option value="crypto">Crypto</option>
                <option value="futures">Futures</option>
                <option value="options">Options</option>
                <option value="other">Other</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="symbol">Symbol</Label>
              <Input
                id="symbol"
                placeholder="AAPL, EURUSD, BTCUSDT"
                className="font-mono uppercase"
                {...form.register("symbol")}
              />
              {form.formState.errors.symbol && (
                <p className="text-xs text-loss">{String(form.formState.errors.symbol.message)}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Side</Label>
              <div className="grid grid-cols-2 gap-2">
                {(["long", "short"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => form.setValue("side", s)}
                    className={cn(
                      "h-11 rounded-md border text-sm font-medium capitalize transition-colors",
                      watched.side === s
                        ? s === "long"
                          ? "border-profit bg-profit/15 text-profit"
                          : "border-loss bg-loss/15 text-loss"
                        : "border-border bg-bg text-text-secondary hover:text-text-primary"
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Status</Label>
              <div className="grid grid-cols-2 gap-2">
                {(["closed", "open"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => form.setValue("status", st)}
                    className={cn(
                      "h-11 rounded-md border text-sm font-medium capitalize transition-colors",
                      watched.status === st
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-border bg-bg text-text-secondary hover:text-text-primary"
                    )}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="quantity">Quantity</Label>
              <Input id="quantity" type="number" inputMode="decimal" step="any" className="font-mono tabular-nums" {...form.register("quantity")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="entry_price">Entry Price</Label>
              <Input id="entry_price" type="number" inputMode="decimal" step="any" className="font-mono tabular-nums" {...form.register("entry_price")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exit_price">Exit Price</Label>
              <Input id="exit_price" type="number" inputMode="decimal" step="any" className="font-mono tabular-nums" {...form.register("exit_price")} />
              {form.formState.errors.exit_price && (
                <p className="text-xs text-loss">{String(form.formState.errors.exit_price.message)}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="stop_loss">Stop Loss</Label>
              <Input id="stop_loss" type="number" inputMode="decimal" step="any" className="font-mono tabular-nums" {...form.register("stop_loss")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="take_profit">Take Profit</Label>
              <Input id="take_profit" type="number" inputMode="decimal" step="any" className="font-mono tabular-nums" {...form.register("take_profit")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fees">Fees / Commissions</Label>
              <Input id="fees" type="number" inputMode="decimal" step="any" className="font-mono tabular-nums" {...form.register("fees")} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="opened_at">Opened At</Label>
              <Input id="opened_at" type="datetime-local" {...form.register("opened_at")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="closed_at">Closed At</Label>
              <Input id="closed_at" type="datetime-local" {...form.register("closed_at")} />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="pnl">Manual P&L Override</Label>
                <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={manualOverride}
                    onChange={(e) => setManualOverride(e.target.checked)}
                    className="rounded border-border"
                  />
                  Override
                </label>
              </div>
              <Input
                id="pnl"
                type="number"
                inputMode="decimal"
                step="0.01"
                disabled={!manualOverride}
                placeholder="Auto-calculated"
                className="font-mono tabular-nums"
                {...form.register("pnl")}
              />
            </div>
          </div>

          {/* Smart Suggestions */}
          {(previewMetrics.pnl !== null && previewMetrics.pnl < 0) || !watched.stop_loss ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-accent/25 bg-accent/5 px-3 py-2 text-xs">
              <Sparkles className="h-3.5 w-3.5 text-accent shrink-0" />
              <span className="text-text-secondary">
                {!watched.stop_loss ? "Tip: Add a Stop Loss so R-multiple is tracked accurately." : "Losing trade? Quick-tag review:"}
              </span>
              {groupedTags.mistake
                .concat(groupedTags.emotion)
                .filter((tg) => !selectedTags.includes(tg.id))
                .slice(0, 4)
                .map((tg) => (
                  <button
                    key={tg.id}
                    type="button"
                    onClick={() => {
                      const next = [...selectedTags, tg.id];
                      setSelectedTags(next);
                      form.setValue("tag_ids", next);
                    }}
                    className="rounded-full border border-accent/40 bg-surface px-2.5 py-0.5 text-[11px] text-accent hover:bg-accent/15"
                  >
                    + {tg.name}
                  </button>
                ))}
            </div>
          ) : null}

          {/* Tags */}
          <div className="space-y-3 pt-2">
            {(["strategy", "emotion", "mistake"] as const).map((kind) => (
              <div key={kind} className="space-y-1.5">
                <Label>{`${kind[0]!.toUpperCase()}${kind.slice(1)} Tags`}</Label>
                <div className="flex flex-wrap gap-2">
                  {groupedTags[kind].map((tag) => {
                    const active = selectedTags.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => toggleTag(tag.id)}
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                          active
                            ? "border-accent bg-accent/20 text-text-primary"
                            : "border-border bg-bg text-text-secondary hover:border-text-secondary/50"
                        )}
                      >
                        {tag.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Rating */}
          <div className="space-y-1.5">
            <Label>Execution Rating (1–5)</Label>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => {
                const current = Number(watched.rating) || 0;
                return (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Rate ${star} stars`}
                    onClick={() => form.setValue("rating", star === current ? 0 : star)}
                    className="p-1.5"
                  >
                    <Star
                      className={cn(
                        "h-5 w-5",
                        star <= current ? "fill-warning text-warning" : "text-text-secondary"
                      )}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Notes & Lessons */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="notes">Trade Notes</Label>
              <textarea
                id="notes"
                rows={3}
                placeholder="Setup thesis, execution details, market context..."
                {...form.register("notes")}
                className="w-full rounded-md border border-border bg-bg p-3 text-sm text-text-primary placeholder:text-text-secondary/70 focus-visible:border-accent focus-visible:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lessons">Lessons Learned</Label>
              <textarea
                id="lessons"
                rows={3}
                placeholder="What will you repeat or fix next time?"
                {...form.register("lessons")}
                className="w-full rounded-md border border-border bg-bg p-3 text-sm text-text-primary placeholder:text-text-secondary/70 focus-visible:border-accent focus-visible:outline-none"
              />
            </div>
          </div>

          {/* Screenshots */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Screenshots ({existingImages.length + pendingFiles.length}/{maxImages})</Label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-elevated px-3 py-1.5 text-xs font-medium hover:bg-elevated/80">
                <ImagePlus className="h-4 w-4" />
                Upload chart
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={handleFileSelect} />
              </label>
            </div>
            {(existingImages.length > 0 || pendingFiles.length > 0) && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {existingImages.map((img) =>
                  img.signed_url ? (
                    <div key={img.id} className="group relative overflow-hidden rounded-md border border-border">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={img.signed_url}
                        alt={img.caption ?? "Saved trade chart"}
                        onClick={() => setLightboxUrl(img.signed_url!)}
                        className="h-24 w-full cursor-pointer object-cover"
                      />
                      <button
                        type="button"
                        aria-label="Delete saved screenshot"
                        onClick={() => removeExistingImage(img.id, img.storage_path)}
                        className="absolute right-1 top-1 rounded bg-black/70 p-1 text-loss"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : null
                )}
                {pendingFiles.map((item, idx) => (
                  <div key={item.previewUrl} className="group relative overflow-hidden rounded-md border border-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.previewUrl}
                      alt={`Chart preview ${idx + 1}`}
                      onClick={() => setLightboxUrl(item.previewUrl)}
                      className="h-24 w-full cursor-pointer object-cover"
                    />
                    <button
                      type="button"
                      aria-label="Remove screenshot"
                      onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute right-1 top-1 rounded bg-black/70 p-1 text-loss"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3 pt-3 sm:flex-row">
            <Button
              type="button"
              size="lg"
              disabled={form.formState.isSubmitting}
              onClick={() => handleSave(false)}
              className="flex-1"
            >
              {initialTrade ? "Update Trade" : "Save Trade"}
            </Button>
            {!initialTrade && (
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={form.formState.isSubmitting}
                onClick={() => handleSave(true)}
                className="flex-1"
              >
                Save & Add Another
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {lightboxUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setLightboxUrl(null)}>
          <button type="button" aria-label="Close preview" className="absolute right-4 top-4 rounded-full bg-surface p-2 text-text-primary">
            <X className="h-5 w-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightboxUrl} alt="Trade chart full preview" className="max-h-[90vh] max-w-[90vw] rounded-lg object-contain" />
        </div>
      )}
    </div>
  );
}
