import Papa from "papaparse";
import type { MarketType, TradeSide } from "@/types/database";
import { calculateGrossPnl, calculateNetPnl } from "@/lib/metrics/trade-math";

export interface CsvColumnMapping {
  symbol: string;
  side: string;
  quantity: string;
  entry_price: string;
  exit_price: string;
  opened_at: string;
  closed_at: string;
  fees: string;
  pnl: string;
  market: string;
  external_id: string;
}

export interface ParsedCsvTradeRow {
  rowNumber: number;
  valid: boolean;
  errors: string[];
  data: {
    market: MarketType;
    symbol: string;
    side: TradeSide;
    status: "open" | "closed";
    quantity: number;
    entry_price: number;
    exit_price: number | null;
    fees: number;
    pnl: number | null;
    opened_at: string;
    closed_at: string | null;
    external_id: string;
    source: string;
  } | null;
  raw: Record<string, string>;
}

const HEADER_ALIASES: Record<keyof CsvColumnMapping, string[]> = {
  symbol: ["symbol", "ticker", "instrument", "asset", "pair", "contract"],
  side: ["side", "direction", "action", "type", "buy/sell", "b/s"],
  quantity: ["quantity", "qty", "size", "shares", "contracts", "volume", "amount", "lots"],
  entry_price: ["entry_price", "entry price", "entry", "open_price", "open price", "avg_entry", "buy price", "price"],
  exit_price: ["exit_price", "exit price", "exit", "close_price", "close price", "sell price"],
  opened_at: ["opened_at", "open_time", "open time", "entry_time", "entry time", "date", "time", "datetime"],
  closed_at: ["closed_at", "close_time", "close time", "exit_time", "exit time"],
  fees: ["fees", "fee", "commission", "commissions", "comm", "swap"],
  pnl: ["pnl", "p&l", "net_pnl", "profit", "net profit", "realized p&l", "realized_pnl"],
  market: ["market", "asset_class", "asset class", "category"],
  external_id: ["external_id", "order_id", "trade_id", "ticket", "id", "exec_id"],
};

export const BROKER_PRESETS: Record<string, Partial<CsvColumnMapping>> = {
  Generic: {},
  TradingView: {
    symbol: "Symbol",
    side: "Side",
    quantity: "Qty",
    entry_price: "Fill Price",
    opened_at: "Closing Time",
    fees: "Commission",
    pnl: "Net Profit",
    external_id: "Order ID",
  },
  MetaTrader: {
    symbol: "Symbol",
    side: "Type",
    quantity: "Volume",
    entry_price: "Price",
    exit_price: "Price.1",
    opened_at: "Time",
    closed_at: "Time.1",
    fees: "Commission",
    pnl: "Profit",
    external_id: "Position",
  },
  InteractiveBrokers: {
    symbol: "Symbol",
    side: "Buy/Sell",
    quantity: "Quantity",
    entry_price: "TradePrice",
    opened_at: "DateTime",
    fees: "IBCommission",
    pnl: "FifoPnlRealized",
    external_id: "TradeID",
  },
};

export function computeHeaderSignature(headers: string[]): string {
  return headers
    .map((h) => h.trim().toLowerCase())
    .sort()
    .join("|");
}

export function autoDetectMapping(headers: string[]): CsvColumnMapping {
  const mapping: CsvColumnMapping = {
    symbol: "",
    side: "",
    quantity: "",
    entry_price: "",
    exit_price: "",
    opened_at: "",
    closed_at: "",
    fees: "",
    pnl: "",
    market: "",
    external_id: "",
  };

  const normalized = headers.map((h) => ({ raw: h, norm: h.trim().toLowerCase() }));

  (Object.keys(HEADER_ALIASES) as Array<keyof CsvColumnMapping>).forEach((field) => {
    const aliases = HEADER_ALIASES[field];
    const match = normalized.find((h) => aliases.includes(h.norm));
    if (match) mapping[field] = match.raw;
  });

  return mapping;
}

export function parseNumericValue(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isParenNegative = trimmed.startsWith("(") && trimmed.endsWith(")");
  const cleaned = trimmed
    .replace(/[()]/g, "")
    .replace(/[$€£₹¥,\s]/g, "")
    .replace(/^\+/, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return isParenNegative ? -Math.abs(num) : num;
}

export function parseDateToIso(raw: string | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const s = raw.trim().replace(/^(\d{4})\.(\d{2})\.(\d{2})/, "$1-$2-$3");
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();

  // Support DD/MM/YYYY HH:mm:ss with strict calendar bounds validation
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const hh = Number(dmy[4] ?? "0");
    const min = Number(dmy[5] ?? "0");
    const sec = Number(dmy[6] ?? "0");
    if (month < 1 || month > 12 || day < 1 || day > 31 || hh > 23 || min > 59 || sec > 59) {
      return null;
    }
    const d = new Date(Date.UTC(year, month - 1, day, hh, min, sec));
    if (
      !Number.isNaN(d.getTime()) &&
      d.getUTCFullYear() === year &&
      d.getUTCMonth() === month - 1 &&
      d.getUTCDate() === day
    ) {
      return d.toISOString();
    }
  }
  return null;
}

export function normalizeSide(raw: string | undefined): TradeSide | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (["long", "buy", "b", "bot", "buy to open"].includes(v)) return "long";
  if (["short", "sell", "s", "sld", "sell short", "sell to open"].includes(v)) return "short";
  return null;
}

export function normalizeMarket(raw: string | undefined, defaultMarket: MarketType): MarketType {
  if (!raw) return defaultMarket;
  const v = raw.trim().toLowerCase();
  if (["stocks", "stock", "equity", "equities"].includes(v)) return "stocks";
  if (["forex", "fx", "currency"].includes(v)) return "forex";
  if (["crypto", "cryptocurrency", "spot", "perp"].includes(v)) return "crypto";
  if (["futures", "future", "fut"].includes(v)) return "futures";
  if (["options", "option", "opt"].includes(v)) return "options";
  return defaultMarket;
}

export function deterministicTradeHash(parts: {
  symbol: string;
  openedAt: string;
  quantity: number;
  entryPrice: number;
}): string {
  const input = `${parts.symbol}|${parts.openedAt}|${parts.quantity}|${parts.entryPrice}`;
  // FNV-1a 64-bit-like deterministic hex hash (zero dependencies, works in browser & Node)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b);
  }
  return `csv_${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function parseCsvText(csvText: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const result = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });
  return {
    headers: result.meta.fields ?? [],
    rows: result.data,
  };
}

export function mapAndValidateCsvRows(
  rows: Record<string, string>[],
  mapping: CsvColumnMapping,
  defaultMarket: MarketType = "stocks"
): ParsedCsvTradeRow[] {
  return rows.map((raw, idx) => {
    const errors: string[] = [];
    const symbolRaw = mapping.symbol ? raw[mapping.symbol]?.trim().toUpperCase() : "";
    if (!symbolRaw) errors.push("Missing symbol");

    const side = normalizeSide(mapping.side ? raw[mapping.side] : undefined);
    if (!side) errors.push("Invalid or missing side (expected long/short or buy/sell)");

    const quantity = parseNumericValue(mapping.quantity ? raw[mapping.quantity] : undefined);
    if (quantity === null || quantity <= 0) errors.push("Invalid quantity");

    const entryPrice = parseNumericValue(mapping.entry_price ? raw[mapping.entry_price] : undefined);
    if (entryPrice === null || entryPrice <= 0) errors.push("Invalid entry price");

    const exitPrice = parseNumericValue(mapping.exit_price ? raw[mapping.exit_price] : undefined);
    const fees = Math.abs(parseNumericValue(mapping.fees ? raw[mapping.fees] : undefined) ?? 0);
    const explicitPnl = parseNumericValue(mapping.pnl ? raw[mapping.pnl] : undefined);

    const openedAt = parseDateToIso(mapping.opened_at ? raw[mapping.opened_at] : undefined);
    if (!openedAt) errors.push("Invalid or missing open time");

    const closedAt = parseDateToIso(mapping.closed_at ? raw[mapping.closed_at] : undefined) ?? (exitPrice !== null || explicitPnl !== null ? openedAt : null);
    const status: "open" | "closed" = exitPrice !== null || explicitPnl !== null ? "closed" : "open";
    const market = normalizeMarket(mapping.market ? raw[mapping.market] : undefined, defaultMarket);

    if (errors.length > 0 || !symbolRaw || !side || quantity === null || entryPrice === null || !openedAt) {
      return { rowNumber: idx + 2, valid: false, errors, data: null, raw };
    }

    let pnl: number | null = explicitPnl;
    if (pnl === null && exitPrice !== null) {
      pnl = calculateNetPnl(
        calculateGrossPnl({ symbol: symbolRaw, market, side, entryPrice, exitPrice, quantity }),
        fees
      );
    }

    const rawExternalId = mapping.external_id ? raw[mapping.external_id]?.trim() : "";
    const externalId =
      rawExternalId && rawExternalId.length > 0
        ? rawExternalId
        : deterministicTradeHash({ symbol: symbolRaw, openedAt, quantity, entryPrice });

    return {
      rowNumber: idx + 2,
      valid: true,
      errors: [],
      data: {
        market,
        symbol: symbolRaw,
        side,
        status,
        quantity,
        entry_price: entryPrice,
        exit_price: exitPrice,
        fees,
        pnl,
        opened_at: openedAt,
        closed_at: closedAt,
        external_id: externalId,
        source: "csv",
      },
      raw,
    };
  });
}

function escapeCsvCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function buildErrorCsv(failedRows: ParsedCsvTradeRow[]): string {
  const payload = failedRows.map((r) => {
    const sanitizedRaw: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.raw)) {
      sanitizedRaw[k] = typeof v === "string" ? escapeCsvCell(v) : v;
    }
    return {
      row_number: r.rowNumber,
      errors: escapeCsvCell(r.errors.join("; ")),
      ...sanitizedRaw,
    };
  });
  return Papa.unparse(payload);
}
