import { describe, expect, it } from "vitest";
import { tradeInputSchema } from "@/lib/validation/trade";

describe("tradeInputSchema", () => {
  it("normalizes symbol to uppercase and requires exit_price + closed_at for closed trades", () => {
    const valid = tradeInputSchema.safeParse({
      market: "stocks",
      symbol: "nvda",
      side: "long",
      status: "closed",
      quantity: 10,
      entry_price: 120,
      exit_price: 130,
      fees: 1,
      opened_at: "2026-01-10T10:00",
      closed_at: "2026-01-10T11:00",
      tag_ids: [],
    });
    expect(valid.success).toBe(true);
    if (valid.success) expect(valid.data.symbol).toBe("NVDA");

    const invalidClosed = tradeInputSchema.safeParse({
      market: "stocks",
      symbol: "nvda",
      side: "long",
      status: "closed",
      quantity: 10,
      entry_price: 120,
      exit_price: "",
      fees: 0,
      opened_at: "2026-01-10T10:00",
      closed_at: "",
      tag_ids: [],
    });
    expect(invalidClosed.success).toBe(false);
  });
});
