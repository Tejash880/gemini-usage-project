export function formatCurrency(amount: number, currency = "USD", signed = false): string {
  if (!Number.isFinite(amount)) return "—";
  const abs = Math.abs(amount);
  const normalizedCurrency = (currency || "USD").trim().toUpperCase() || "USD";
  let formatted: string;
  try {
    formatted = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: normalizedCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(abs);
  } catch {
    formatted = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(abs);
  }

  if (amount > 0) return signed ? `+${formatted}` : formatted;
  if (amount < 0) return `-${formatted}`;
  return signed ? `+${formatted}` : formatted;
}

export function formatSignedPnl(amount: number | null | undefined, currency = "USD"): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return "—";
  return formatCurrency(amount, currency, true);
}

export function formatRMultiple(r: number | null | undefined): string {
  if (r === null || r === undefined || Number.isNaN(r)) return "—";
  const sign = r > 0 ? "+" : "";
  return `${sign}${r.toFixed(2)}R`;
}

export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return "—";
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function formatProfitFactor(pf: number | null): string {
  if (pf === null) return "—";
  if (!Number.isFinite(pf)) return "∞";
  return pf.toFixed(2);
}

export function normalizeTimeZone(tz: string | null | undefined): string {
  const trimmed = (tz ?? "").trim();
  if (!trimmed) return "UTC";
  const mapped = trimmed === "Asia/Calcutta" ? "Asia/Kolkata" : trimmed;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: mapped });
    return mapped;
  } catch {
    return "UTC";
  }
}

export function formatDateDisplay(iso: string | null | undefined, timeZone = "UTC"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: normalizeTimeZone(timeZone),
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
}

export function formatDateTimeDisplay(iso: string | null | undefined, timeZone = "UTC"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: normalizeTimeZone(timeZone),
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function getPnlColorClass(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || amount === 0) return "text-text-secondary";
  return amount > 0 ? "text-profit" : "text-loss";
}
