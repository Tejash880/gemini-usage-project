"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { deleteTradesAction } from "@/app/(app)/trades/actions";
import { TradeDetailDrawer } from "@/components/trades/trade-detail-drawer";
import { formatDateDisplay, formatRMultiple, formatSignedPnl, getPnlColorClass } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import type { Tag, Trade, TradeAiReview } from "@/types/database";

interface ConnectionFilterItem {
  id: string;
  label: string;
  firm_name: string;
  account_login: string;
  platform: string;
}

interface TradeListClientProps {
  initialTrades: Trade[];
  tags: Tag[];
  connections?: ConnectionFilterItem[];
  currency: string;
  timezone?: string;
}

const PAGE_SIZE = 50;

export function TradeListClient({
  initialTrades,
  tags,
  connections = [],
  currency,
  timezone = "UTC",
}: TradeListClientProps) {
  const [trades, setTrades] = useState<Trade[]>(initialTrades);

  useEffect(() => {
    setTrades(initialTrades);
  }, [initialTrades]);
  const [search, setSearch] = useState("");
  const [accountId, setAccountId] = useState("all");
  const [market, setMarket] = useState("all");
  const [side, setSide] = useState("all");
  const [status, setStatus] = useState("all");
  const [outcome, setOutcome] = useState("all");
  const [tagId, setTagId] = useState("all");
  const [sortBy, setSortBy] = useState<"date" | "pnl" | "r">("date");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeTrade, setActiveTrade] = useState<Trade | null>(null);

  const filtered = useMemo(() => {
    return trades
      .filter((t) => {
        if (search && !t.symbol.toLowerCase().includes(search.toLowerCase())) return false;
        if (accountId === "manual" && t.connection_id) return false;
        if (accountId !== "all" && accountId !== "manual" && t.connection_id !== accountId) return false;
        if (market !== "all" && t.market !== market) return false;
        if (side !== "all" && t.side !== side) return false;
        if (status !== "all" && t.status !== status) return false;
        if (outcome === "win" && !(t.pnl !== null && t.pnl > 0)) return false;
        if (outcome === "loss" && !(t.pnl !== null && t.pnl < 0)) return false;
        if (outcome === "breakeven" && t.pnl !== 0) return false;
        if (tagId !== "all" && !(t.tags ?? []).some((tg) => tg.id === tagId)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "pnl") return (b.pnl ?? -Infinity) - (a.pnl ?? -Infinity);
        if (sortBy === "r") return (b.r_multiple ?? -Infinity) - (a.r_multiple ?? -Infinity);
        return new Date(b.closed_at ?? b.opened_at).getTime() - new Date(a.closed_at ?? a.opened_at).getTime();
      });
  }, [trades, search, accountId, market, side, status, outcome, tagId, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function handleBulkDelete() {
    if (selectedIds.length === 0) return;
    const res = await deleteTradesAction(selectedIds);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setTrades((prev) => prev.filter((t) => !selectedIds.includes(t.id)));
    setSelectedIds([]);
    toast.success(`Deleted ${selectedIds.length} trade(s).`);
  }

  function handleReviewUpdated(tradeId: string, review: TradeAiReview) {
    setTrades((prev) => prev.map((t) => (t.id === tradeId ? { ...t, ai_review: review } : t)));
    setActiveTrade((prev) => (prev && prev.id === tradeId ? { ...prev, ai_review: review } : prev));
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Trades</h1>
          <p className="text-sm text-text-secondary">
            {filtered.length} trade{filtered.length === 1 ? "" : "s"} matching filters
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && (
            <Button variant="danger" size="sm" onClick={handleBulkDelete}>
              <Trash2 className="h-4 w-4" />
              Delete ({selectedIds.length})
            </Button>
          )}
          <Button asChild variant="secondary" size="sm">
            <Link href="/import">
              <Upload className="h-4 w-4" />
              Import CSV
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/trades/new">
              <Plus className="h-4 w-4" />
              Add Trade
            </Link>
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
          <div className="relative col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-text-secondary" />
            <Input
              aria-label="Search symbol"
              placeholder="Symbol..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="pl-9 font-mono uppercase"
            />
          </div>
          <select aria-label="Filter account" value={accountId} onChange={(e) => { setAccountId(e.target.value); setPage(1); }} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
            <option value="all">All accounts</option>
            <option value="manual">Manual / CSV</option>
            {connections.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <select aria-label="Filter market" value={market} onChange={(e) => setMarket(e.target.value)} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
            <option value="all">All markets</option>
            <option value="stocks">Stocks</option>
            <option value="forex">Forex</option>
            <option value="crypto">Crypto</option>
            <option value="futures">Futures</option>
            <option value="options">Options</option>
            <option value="other">Other</option>
          </select>
          <select aria-label="Filter side" value={side} onChange={(e) => setSide(e.target.value)} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
            <option value="all">All sides</option>
            <option value="long">Long</option>
            <option value="short">Short</option>
          </select>
          <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
            <option value="all">All status</option>
            <option value="closed">Closed</option>
            <option value="open">Open</option>
          </select>
          <select aria-label="Filter outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
            <option value="all">All outcomes</option>
            <option value="win">Winners</option>
            <option value="loss">Losers</option>
            <option value="breakeven">Breakeven</option>
          </select>
          <select aria-label="Filter tag" value={tagId} onChange={(e) => setTagId(e.target.value)} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
            <option value="all">All tags</option>
            {tags.map((tg) => <option key={tg.id} value={tg.id}>{tg.name} ({tg.kind})</option>)}
          </select>
          <select aria-label="Sort trades" value={sortBy} onChange={(e) => setSortBy(e.target.value as "date" | "pnl" | "r")} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
            <option value="date">Sort: Date</option>
            <option value="pnl">Sort: P&L</option>
            <option value="r">Sort: R-Multiple</option>
          </select>
        </div>
      </Card>

      {pageItems.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-text-secondary">No trades found. Add your first trade or adjust filters.</p>
        </Card>
      ) : (
        <>
          {/* Desktop Table */}
          <Card className="hidden md:block">
            <div className="w-full overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-elevated/50 text-xs uppercase text-text-secondary whitespace-nowrap">
                  <tr>
                    <th className="px-3 py-2.5 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all on page"
                        checked={pageItems.every((t) => selectedIds.includes(t.id))}
                        onChange={(e) =>
                          setSelectedIds(e.target.checked ? pageItems.map((t) => t.id) : [])
                        }
                      />
                    </th>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Symbol</th>
                    <th className="px-3 py-2.5">Side</th>
                    <th className="px-3 py-2.5">Market</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-3 py-2.5 text-right">Net P&amp;L</th>
                    <th className="px-3 py-2.5 text-right">R</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border whitespace-nowrap">
                  {pageItems.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => setActiveTrade(t)}
                      className="cursor-pointer transition-colors hover:bg-elevated/60"
                    >
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${t.symbol}`}
                          checked={selectedIds.includes(t.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                            )
                          }
                        />
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-text-secondary">
                        {formatDateDisplay(t.closed_at ?? t.opened_at, timezone)}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold">{t.symbol}</td>
                      <td className="px-3 py-2.5">
                        <span className={cn("rounded px-2 py-0.5 text-xs uppercase", t.side === "long" ? "bg-profit/15 text-profit" : "bg-loss/15 text-loss")}>
                          {t.side}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 capitalize text-text-secondary">{t.market}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{t.quantity}</td>
                      <td className={cn("px-3 py-2.5 text-right font-mono font-medium tabular-nums", getPnlColorClass(t.pnl))}>
                        {formatSignedPnl(t.pnl, currency)}
                      </td>
                      <td className={cn("px-3 py-2.5 text-right font-mono tabular-nums", getPnlColorClass(t.r_multiple))}>
                        {formatRMultiple(t.r_multiple)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile Card List */}
          <div className="space-y-2.5 md:hidden">
            {pageItems.map((t) => (
              <Card key={t.id} onClick={() => setActiveTrade(t)} className="card-interactive cursor-pointer p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold">{t.symbol}</span>
                    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium uppercase", t.side === "long" ? "bg-profit/15 text-profit" : "bg-loss/15 text-loss")}>
                      {t.side}
                    </span>
                  </div>
                  <span className={cn("font-mono text-sm font-semibold tabular-nums", getPnlColorClass(t.pnl))}>
                    {formatSignedPnl(t.pnl, currency)}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-text-secondary">
                  <span>{formatDateDisplay(t.closed_at ?? t.opened_at, timezone)} · {t.market}</span>
                  <span className="font-mono tabular-nums">{formatRMultiple(t.r_multiple)}</span>
                </div>
              </Card>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-text-secondary">
              <span>Page {page} of {totalPages}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          )}
        </>
      )}

      <TradeDetailDrawer
        trade={activeTrade}
        currency={currency}
        timezone={timezone}
        onClose={() => setActiveTrade(null)}
        onReviewUpdated={handleReviewUpdated}
      />
    </div>
  );
}
