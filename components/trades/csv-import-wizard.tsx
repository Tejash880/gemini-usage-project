"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  autoDetectMapping,
  BROKER_PRESETS,
  buildErrorCsv,
  computeHeaderSignature,
  mapAndValidateCsvRows,
  parseCsvText,
  type CsvColumnMapping,
  type ParsedCsvTradeRow,
} from "@/lib/csv/parser";
import { PLAN_LIMITS } from "@/lib/plans/limits";
import { AiTradeRecorder, type RecorderConnectionOption } from "@/components/ai/ai-trade-recorder";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import type { MarketType, PlanType } from "@/types/database";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAPPING_FIELDS: { key: keyof CsvColumnMapping; label: string; required?: boolean }[] = [
  { key: "symbol", label: "Symbol", required: true },
  { key: "side", label: "Side (Long/Short)", required: true },
  { key: "quantity", label: "Quantity", required: true },
  { key: "entry_price", label: "Entry Price", required: true },
  { key: "opened_at", label: "Open Time", required: true },
  { key: "exit_price", label: "Exit Price" },
  { key: "closed_at", label: "Close Time" },
  { key: "fees", label: "Fees / Commission" },
  { key: "pnl", label: "Net P&L" },
  { key: "market", label: "Market" },
  { key: "external_id", label: "External Order ID" },
];

export function CsvImportWizard({
  plan,
  connections = [],
  currency = "USD",
  initialMode = "csv",
  defaultConnectionId = "",
}: {
  plan: PlanType;
  connections?: RecorderConnectionOption[];
  currency?: string;
  initialMode?: "csv" | "ai";
  defaultConnectionId?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"csv" | "ai">(initialMode);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<CsvColumnMapping>(() => autoDetectMapping([]));
  const [defaultMarket, setDefaultMarket] = useState<MarketType>("stocks");
  const [parsedRows, setParsedRows] = useState<ParsedCsvTradeRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [summary, setSummary] = useState<{ imported: number; skippedDuplicates: number; failed: number } | null>(null);

  const maxRows = PLAN_LIMITS[plan].csvMaxRows;

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      toast.error("CSV file exceeds 5 MB limit.");
      return;
    }

    const text = await file.text();
    const { headers: h, rows } = parseCsvText(text);
    if (rows.length === 0) {
      toast.error("CSV appears empty.");
      return;
    }
    if (rows.length > 5000) {
      toast.error("Maximum 5,000 rows per import.");
      return;
    }

    setHeaders(h);
    setRawRows(rows);

    const sig = computeHeaderSignature(h);
    const saved = typeof window !== "undefined" ? localStorage.getItem(`edgelog_csv_map_${sig}`) : null;
    if (saved) {
      try {
        setMapping(JSON.parse(saved) as CsvColumnMapping);
        toast.success("Loaded saved column mapping for this CSV format.");
      } catch {
        setMapping(autoDetectMapping(h));
      }
    } else {
      setMapping(autoDetectMapping(h));
    }
    setStep(2);
  }

  function applyPreset(presetName: string) {
    const preset = BROKER_PRESETS[presetName];
    if (!preset) return;
    setMapping((prev) => ({ ...prev, ...preset }));
  }

  function saveCurrentMapping() {
    const sig = computeHeaderSignature(headers);
    localStorage.setItem(`edgelog_csv_map_${sig}`, JSON.stringify(mapping));
    toast.success("Column mapping saved for future imports.");
  }

  function goToPreview() {
    const validated = mapAndValidateCsvRows(rawRows, mapping, defaultMarket);
    setParsedRows(validated);
    setStep(3);
  }

  async function runImport() {
    const validRows = parsedRows.filter((r) => r.valid && r.data).map((r) => r.data!);
    if (validRows.length === 0) {
      toast.error("No valid rows to import.");
      return;
    }
    setImporting(true);
    try {
      const res = await fetch("/api/trades/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: validRows }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Import failed.");
        return;
      }
      const failedValidation = parsedRows.filter((r) => !r.valid).length;
      setSummary({
        imported: data.imported,
        skippedDuplicates: data.skippedDuplicates,
        failed: failedValidation + (data.failed ?? 0),
      });
      setStep(4);
      router.refresh();
    } catch {
      toast.error("Network error during import.");
    } finally {
      setImporting(false);
    }
  }

  function downloadErrors() {
    const failed = parsedRows.filter((r) => !r.valid);
    const csv = buildErrorCsv(failed);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "edgelog-import-errors.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const validCount = parsedRows.filter((r) => r.valid).length;
  const invalidCount = parsedRows.length - validCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Import &amp; Record Trades</h1>
          <p className="text-sm text-text-secondary">
            {mode === "ai"
              ? "Paste vague trade notes, copied MT5 history, or MT5 HTML statements — AI structures and records them automatically."
              : `Step ${step} of 4 · Plan limit: up to ${maxRows.toLocaleString()} rows per CSV import`}
          </p>
        </div>
        <div className="flex rounded-lg border border-border bg-surface p-1">
          <button
            type="button"
            onClick={() => setMode("csv")}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition",
              mode === "csv" ? "bg-accent text-white" : "text-text-secondary hover:text-text-primary"
            )}
          >
            CSV File Upload
          </button>
          <button
            type="button"
            onClick={() => setMode("ai")}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-medium transition",
              mode === "ai" ? "bg-accent text-white" : "text-text-secondary hover:text-text-primary"
            )}
          >
            AI Paste &amp; MT5 Report
          </button>
        </div>
      </div>

      {mode === "ai" && (
        <AiTradeRecorder
          connections={connections}
          defaultConnectionId={defaultConnectionId}
          currency={currency}
        />
      )}

      {mode === "csv" && step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle>1. Upload Broker CSV</CardTitle>
            <CardDescription>Max 5 MB and 5,000 rows. Duplicates are skipped automatically.</CardDescription>
          </CardHeader>
          <CardContent>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-border bg-bg p-12 text-center transition-colors hover:border-accent">
              <FileSpreadsheet className="mb-3 h-10 w-10 text-accent" />
              <span className="text-sm font-medium">Click to choose a CSV file</span>
              <span className="mt-1 text-xs text-text-secondary">Supports TradingView, MetaTrader, IBKR, or any generic broker CSV</span>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleFileUpload} />
            </label>
          </CardContent>
        </Card>
      )}

      {mode === "csv" && step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle>2. Map Columns ({rawRows.length} rows detected)</CardTitle>
            <CardDescription>Auto-detected common headers. Adjust any column below.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <Label htmlFor="preset">Preset:</Label>
                <select id="preset" onChange={(e) => applyPreset(e.target.value)} className="h-9 rounded-md border border-border bg-bg px-3 py-1.5 text-xs leading-normal text-text-primary">
                  {Object.keys(BROKER_PRESETS).map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <Label htmlFor="defaultMarket">Default Market:</Label>
                <select id="defaultMarket" value={defaultMarket} onChange={(e) => setDefaultMarket(e.target.value as MarketType)} className="h-9 rounded-md border border-border bg-bg px-3 py-1.5 text-xs leading-normal text-text-primary">
                  <option value="stocks">Stocks</option>
                  <option value="forex">Forex</option>
                  <option value="crypto">Crypto</option>
                  <option value="futures">Futures</option>
                  <option value="options">Options</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <Button type="button" variant="secondary" size="sm" onClick={saveCurrentMapping}>
                Save this mapping
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {MAPPING_FIELDS.map((f) => (
                <div key={f.key} className="space-y-1">
                  <Label htmlFor={`map_${f.key}`}>
                    {f.label} {f.required && <span className="text-loss">*</span>}
                  </Label>
                  <select
                    id={`map_${f.key}`}
                    value={mapping[f.key]}
                    onChange={(e) => setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    className="h-10 w-full rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary"
                  >
                    <option value="">— Not mapped —</option>
                    {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </div>
              ))}
            </div>

            <div className="flex justify-between pt-2">
              <Button variant="secondary" onClick={() => setStep(1)}>Back</Button>
              <Button onClick={goToPreview}>Preview First 20 Rows</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {mode === "csv" && step === 3 && (
        <Card>
          <CardHeader>
            <CardTitle>3. Preview & Validate</CardTitle>
            <CardDescription>
              {validCount} valid rows · {invalidCount} rows with errors (showing first 20 rows)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-elevated text-text-secondary">
                  <tr>
                    <th className="p-2.5">Row</th>
                    <th className="p-2.5">Symbol</th>
                    <th className="p-2.5">Side</th>
                    <th className="p-2.5">Qty</th>
                    <th className="p-2.5">Entry</th>
                    <th className="p-2.5">P&L</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {parsedRows.slice(0, 20).map((r) => (
                    <tr key={r.rowNumber} className={r.valid ? "" : "bg-loss/10"}>
                      <td className="p-2.5 font-mono">{r.rowNumber}</td>
                      <td className="p-2.5 font-mono">{r.data?.symbol ?? "—"}</td>
                      <td className="p-2.5 uppercase">{r.data?.side ?? "—"}</td>
                      <td className="p-2.5 font-mono">{r.data?.quantity ?? "—"}</td>
                      <td className="p-2.5 font-mono">{r.data?.entry_price ?? "—"}</td>
                      <td className="p-2.5 font-mono">{r.data?.pnl ?? "—"}</td>
                      <td className="p-2.5">
                        {r.valid ? (
                          <span className="text-profit">Valid</span>
                        ) : (
                          <span className="text-loss">{r.errors.join(", ")}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap justify-between gap-2">
              <Button variant="secondary" onClick={() => setStep(2)}>Back to Mapping</Button>
              <div className="flex gap-2">
                {invalidCount > 0 && (
                  <Button variant="secondary" onClick={downloadErrors}>
                    <Download className="h-4 w-4" />
                    Download Error CSV
                  </Button>
                )}
                <Button onClick={runImport} disabled={importing || validCount === 0}>
                  <Upload className="h-4 w-4" />
                  {importing ? "Importing..." : `Import ${validCount} Valid Trades`}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {mode === "csv" && step === 4 && summary && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-profit" />
              Import Complete
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-md border border-border bg-bg p-4">
                <div className="font-mono text-2xl font-semibold text-profit tabular-nums">{summary.imported}</div>
                <div className="text-xs text-text-secondary">Imported</div>
              </div>
              <div className="rounded-md border border-border bg-bg p-4">
                <div className="font-mono text-2xl font-semibold text-warning tabular-nums">{summary.skippedDuplicates}</div>
                <div className="text-xs text-text-secondary">Duplicates Skipped</div>
              </div>
              <div className="rounded-md border border-border bg-bg p-4">
                <div className="font-mono text-2xl font-semibold text-loss tabular-nums">{summary.failed}</div>
                <div className="text-xs text-text-secondary">Failed</div>
              </div>
            </div>
            <div className="flex gap-3">
              <Button onClick={() => router.push("/trades")}>View Trades</Button>
              <Button variant="secondary" onClick={() => { setStep(1); setSummary(null); }}>Import Another File</Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
