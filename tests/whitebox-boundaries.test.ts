import { beforeEach, describe, expect, it } from "vitest";
import { encryptSecret, decryptSecret } from "@/lib/brokers/crypto";
import {
  formatCurrency,
  formatDateDisplay,
  formatDateTimeDisplay,
  formatPercent,
  formatProfitFactor,
  formatRMultiple,
  formatSignedPnl,
  getPnlColorClass,
  normalizeTimeZone,
} from "@/lib/utils/format";
import { checkRateLimit } from "@/lib/utils/rate-limit";
import { tradeInputSchema, validateImageUpload, MAX_IMAGE_BYTES } from "@/lib/validation/trade";
import {
  buildErrorCsv,
  mapAndValidateCsvRows,
  parseCsvText,
  parseDateToIso,
  parseNumericValue,
} from "@/lib/csv/parser";
import {
  formatMetaApiProvisioningError,
  mapMetaApiPositionsToTrades,
  normalizeExternalTrade,
} from "@/lib/brokers/adapters";
import { computeTradingForensics } from "@/lib/ai/forensics";
import type { Trade } from "@/types/database";

function makeClosedTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: crypto.randomUUID(),
    user_id: "u1",
    market: "forex",
    symbol: "EURUSD",
    side: "long",
    status: "closed",
    quantity: 0.5,
    entry_price: 1.08,
    exit_price: 1.09,
    stop_loss: 1.075,
    take_profit: 1.095,
    fees: 2,
    pnl: 100,
    r_multiple: 2,
    opened_at: "2026-10-01T08:00:00Z",
    closed_at: "2026-10-01T09:00:00Z",
    notes: null,
    lessons: null,
    rating: 4,
    external_id: null,
    source: "manual",
    ai_review: null,
    created_at: "2026-10-01T09:00:00Z",
    ...overrides,
  };
}

describe("White-Box Cryptography & Secret Boundaries", () => {
  beforeEach(() => {
    process.env.BROKER_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  it("round-trips unicode and 3000+ char multi-scoped tokens cleanly with AES-256-GCM", () => {
    const payload = JSON.stringify({
      v: 1,
      investorPassword: "DemoInvPass!123{€£}",
      metaApiToken: "eyJhbGciOiJSUzUxMiJ9." + "x".repeat(3200),
    });
    const enc = encryptSecret(payload);
    expect(enc.split(".")).toHaveLength(3);
    expect(decryptSecret(enc)).toBe(payload);
  });

  it("throws clearly on malformed ciphertext or missing encryption key", () => {
    expect(() => decryptSecret("not-a-valid-ciphertext")).toThrow(/Malformed encrypted secret/);
    const prev = process.env.BROKER_ENCRYPTION_KEY;
    delete process.env.BROKER_ENCRYPTION_KEY;
    expect(() => encryptSecret("test")).toThrow(/Missing BROKER_ENCRYPTION_KEY/);
    process.env.BROKER_ENCRYPTION_KEY = prev;
  });

  it("hashes non-hex passphrases deterministically to 256-bit keys", () => {
    process.env.BROKER_ENCRYPTION_KEY = "custom-passphrase-not-64-hex";
    const cipher = encryptSecret("secret-pass");
    expect(decryptSecret(cipher)).toBe("secret-pass");
  });
});

describe("White-Box Formatters & Rate-Limiter Boundaries", () => {
  it("handles NaN, Infinity, -0, and invalid currency codes without throwing RangeError", () => {
    expect(formatCurrency(NaN, "USD")).toBe("—");
    expect(formatCurrency(Infinity, "USD")).toBe("—");
    expect(formatCurrency(-Infinity, "USD")).toBe("—");
    expect(formatCurrency(123.45, "INVALID_CUR")).toBe("$123.45");
    expect(formatCurrency(-0, "USD")).toBe("$0.00");
    expect(formatCurrency(-50.25, "USD", true)).toBe("-$50.25");
    expect(formatSignedPnl(undefined)).toBe("—");
    expect(formatSignedPnl(0)).toBe("+$0.00");
    expect(formatRMultiple(null)).toBe("—");
    expect(formatRMultiple(-1.255)).toBe("-1.25R");
    expect(formatPercent(null)).toBe("—");
    expect(formatProfitFactor(Infinity)).toBe("∞");
    expect(getPnlColorClass(0)).toBe("text-text-secondary");
  });

  it("normalizes invalid/legacy timezones and handles invalid dates cleanly", () => {
    expect(normalizeTimeZone("Asia/Calcutta")).toBe("Asia/Kolkata");
    expect(normalizeTimeZone("Mars/Olympus_Mons")).toBe("UTC");
    expect(normalizeTimeZone("")).toBe("UTC");
    expect(formatDateDisplay("invalid-iso-timestamp")).toBe("—");
    expect(formatDateTimeDisplay(null)).toBe("—");
  });

  it("enforces rate limits per key, resets after window, and sweeps stale buckets", () => {
    const key = `wb-rl-${Date.now()}`;
    const r1 = checkRateLimit(key, 2, 60_000);
    const r2 = checkRateLimit(key, 2, 60_000);
    const r3 = checkRateLimit(key, 2, 60_000);
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);

    // Zero-window expires immediately on next check
    const expired = `wb-rl-exp-${Date.now()}`;
    expect(checkRateLimit(expired, 1, -1).allowed).toBe(true);
    expect(checkRateLimit(expired, 1, 60_000).allowed).toBe(true);
  });
});

describe("White-Box Trade Validation & CSV Parser Edge Cases", () => {
  it("rejects non-finite quantities, invalid dates, bad ratings, and closed trades without exit_price", () => {
    const base = {
      market: "forex",
      symbol: "xauusd",
      side: "long",
      status: "closed",
      quantity: 0.1,
      entry_price: 2600,
      exit_price: 2610,
      opened_at: "2026-12-01T10:00:00Z",
      closed_at: "2026-12-01T11:00:00Z",
    };

    expect(tradeInputSchema.safeParse(base).success).toBe(true);
    expect(tradeInputSchema.safeParse({ ...base, quantity: "Infinity" }).success).toBe(false);
    expect(tradeInputSchema.safeParse({ ...base, exit_price: "Infinity" }).success).toBe(false);
    expect(tradeInputSchema.safeParse({ ...base, opened_at: "not-a-date" }).success).toBe(false);
    expect(tradeInputSchema.safeParse({ ...base, closed_at: "bad-date" }).success).toBe(false);
    expect(tradeInputSchema.safeParse({ ...base, exit_price: "" }).success).toBe(false);
    expect(tradeInputSchema.safeParse({ ...base, rating: 6 }).success).toBe(false);
    expect(tradeInputSchema.safeParse({ ...base, status: "open", exit_price: "", closed_at: null }).success).toBe(true);
  });

  it("validates image size and MIME boundaries strictly", () => {
    expect(validateImageUpload({ type: "image/png", size: MAX_IMAGE_BYTES })).toBeNull();
    expect(validateImageUpload({ type: "image/png", size: MAX_IMAGE_BYTES + 1 })).toContain("5 MB");
    expect(validateImageUpload({ type: "image/gif", size: 1024 })).toContain("JPEG, PNG, and WebP");
  });

  it("rejects Infinity in CSV numbers, calendar overflows in DD/MM/YYYY, and guards formula injection", () => {
    expect(parseNumericValue("Infinity")).toBeNull();
    expect(parseNumericValue("-Infinity")).toBeNull();
    expect(parseNumericValue("(1,250.50)")).toBe(-1250.5);
    expect(parseDateToIso("31/02/2026")).toBeNull();
    expect(parseDateToIso("15/13/2026")).toBeNull();
    expect(parseDateToIso("25/11/2026 14:30:00")).toBe("2026-11-25T14:30:00.000Z");

    const { rows } = parseCsvText("Symbol,Side,Quantity,Price,Time\n=CMD(),Buy,1,100,2026-11-01T10:00:00Z");
    const validated = mapAndValidateCsvRows(rows, {
      symbol: "Symbol",
      side: "Side",
      quantity: "Quantity",
      entry_price: "Price",
      exit_price: "",
      opened_at: "Time",
      closed_at: "",
      fees: "",
      pnl: "",
      market: "",
      external_id: "",
    });
    expect(validated[0]?.valid).toBe(true);

    const errCsv = buildErrorCsv([
      {
        rowNumber: 2,
        valid: false,
        errors: ["=bad formula"],
        data: null,
        raw: { Symbol: "=HYPERLINK(\"http://evil\")" },
      },
    ]);
    expect(errCsv).toContain("'=bad formula");
    expect(errCsv).toContain("'=HYPERLINK");
  });
});

describe("White-Box Broker Adapter Guards & Trading Forensics", () => {
  it("guards invalid dates in normalizeExternalTrade and invalid open MT5 positions", () => {
    const t = normalizeExternalTrade(
      {
        externalId: "bad-date-1",
        symbol: "EURUSD",
        side: "BUY",
        quantity: 0.1,
        entryPrice: 1.08,
        exitPrice: 1.085,
        openedAt: "definitely-not-a-date",
        closedAt: "still-not-a-date",
      },
      "mt5",
      "11111111-2222-3333-4444-555555555555"
    );
    expect(Number.isNaN(new Date(t.opened_at).getTime())).toBe(false);
    expect(t.closed_at).toBe(t.opened_at);

    const positions = mapMetaApiPositionsToTrades(
      [
        { id: "p-bad-1", symbol: "EURUSD", volume: NaN, openPrice: 1.08 },
        { id: "p-bad-2", symbol: "EURUSD", volume: 0.2, openPrice: -5 },
        { id: "p-ok", symbol: "XAUUSD", type: "POSITION_TYPE_BUY", volume: 0.1, openPrice: 2650 },
      ],
      "mt5",
      "11111111-2222-3333-4444-555555555555"
    );
    expect(positions).toHaveLength(1);
    expect(positions[0]?.external_id).toBe("mt5:11111111:open-p-ok");

    expect(
      formatMetaApiProvisioningError({
        status: 403,
        message: "To allow trading account please top up",
        server: "FundingPips-SIM1",
        knownServers: ["FundingPips-SIM1"],
      })
    ).toContain("MetaApi free account quota");
  });

  it("detects revenge re-entry, consecutive-loss tilt, overtrading decay, and disposition effect", () => {
    const trades: Trade[] = [
      // Trade 1: Loss closed at 10:00 (held 10m)
      makeClosedTrade({
        pnl: -100,
        stop_loss: 1.075,
        opened_at: "2026-10-05T09:50:00Z",
        closed_at: "2026-10-05T10:00:00Z",
      }),
      // Trade 2: Rapid revenge trade opened 5m later, also loses (held 60m)
      makeClosedTrade({
        pnl: -150,
        stop_loss: null,
        opened_at: "2026-10-05T10:05:00Z",
        closed_at: "2026-10-05T11:05:00Z",
      }),
      // Trade 3: After 2 consecutive losses (held 5m, winner)
      makeClosedTrade({
        pnl: 80,
        stop_loss: 1.075,
        opened_at: "2026-10-05T13:00:00Z",
        closed_at: "2026-10-05T13:05:00Z",
      }),
    ];

    const f = computeTradingForensics(trades, { startingBalance: 5000 });
    expect(f.sampleSize).toBe(3);
    expect(f.revengeAudit.rapidReentryCount).toBe(1);
    expect(f.revengeAudit.rapidReentryNetPnl).toBe(-150);
    expect(f.revengeAudit.after2ConsecutiveLossesCount).toBe(1);
    expect(f.riskDiscipline.noStopLossCount).toBe(1);
    expect(f.riskDiscipline.dispositionEffectWarning).toBe(true);
    expect(f.overtradingDecay.some((b) => b.bucket === "Trades 3-4/day")).toBe(true);
  });
});
