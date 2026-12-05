import { describe, expect, it } from "vitest";
import {
  autoDetectMapping,
  mapAndValidateCsvRows,
  parseCsvText,
  parseNumericValue,
} from "@/lib/csv/parser";

describe("CSV parser and mapper", () => {
  it("parses currency symbols, commas, and negative parentheses", () => {
    expect(parseNumericValue("$1,250.50")).toBe(1250.5);
    expect(parseNumericValue("($320.25)")).toBe(-320.25);
    expect(parseNumericValue("€42.10")).toBe(42.1);
  });

  it("auto-detects headers, maps rows, and generates deterministic external_id", () => {
    const csv = [
      "Symbol,Side,Qty,Entry Price,Exit Price,Open Time,Commission",
      "AAPL,Buy,10,$150.00,$160.00,2026-01-10 14:30:00,$1.50",
      "INVALID,,0,-5,10,bad-date,0",
    ].join("\n");

    const { headers, rows } = parseCsvText(csv);
    const mapping = autoDetectMapping(headers);
    const parsed = mapAndValidateCsvRows(rows, mapping, "stocks");

    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.valid).toBe(true);
    expect(parsed[0]?.data?.pnl).toBe(98.5);
    expect(parsed[0]?.data?.external_id).toMatch(/^csv_/);

    // Re-running produces identical external_id for deduplication
    const parsedAgain = mapAndValidateCsvRows(rows, mapping, "stocks");
    expect(parsedAgain[0]?.data?.external_id).toBe(parsed[0]?.data?.external_id);

    expect(parsed[1]?.valid).toBe(false);
    expect(parsed[1]?.errors.length).toBeGreaterThan(0);
  });
});
