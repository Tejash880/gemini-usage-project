import { describe, expect, it } from "vitest";
import { canAddTrades, canUseAiFeature } from "@/lib/plans/limits";

describe("plan-limit logic (Free-for-All mode)", () => {
  it("allows unlimited trades for all users", () => {
    expect(canAddTrades("free", 1000, 500).allowed).toBe(true);
    expect(canAddTrades("pro", 10000, 500).allowed).toBe(true);
  });

  it("enforces fair-use AI monthly caps", () => {
    expect(canUseAiFeature("free", "review", 199).allowed).toBe(true);
    expect(canUseAiFeature("free", "review", 200).allowed).toBe(false);
    expect(canUseAiFeature("free", "chat", 299).allowed).toBe(true);
    expect(canUseAiFeature("free", "chat", 300).allowed).toBe(false);
  });
});
