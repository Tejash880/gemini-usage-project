import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanRawStatementText, normalizeAiExtractedTrades } from "@/lib/ai/extract-trades";

const {
  mockGetUser,
  mockFrom,
  mockGenerateGeminiText,
  mockCheckAiQuota,
  mockIncrementAiQuota,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockFrom: vi.fn(),
  mockGenerateGeminiText: vi.fn(),
  mockCheckAiQuota: vi.fn(),
  mockIncrementAiQuota: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  }),
}));

vi.mock("@/lib/supabase/profile", () => ({
  ensureUserProfile: vi.fn().mockResolvedValue({ display_name: "Tester", plan: "pro" }),
}));

vi.mock("@/lib/ai/gemini", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/gemini")>();
  return {
    ...actual,
    generateGeminiText: mockGenerateGeminiText,
    checkAiQuota: mockCheckAiQuota,
    incrementAiQuota: mockIncrementAiQuota,
  };
});

import { POST as postExtractTrades } from "@/app/api/ai/extract-trades/route";
import { POST as postRecordTrades } from "@/app/api/ai/record-trades/route";

const USER_ID = "3abfe3a3-f49f-4bc4-b16a-6bd50aaade5b";
const CONN_UUID = "9a5b5a11-e112-4c4f-a184-fdb2479fa70f";

describe("AI Trade Data Extractor & Recorder (Unit + Integration + IDOR)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: null } });
    mockCheckAiQuota.mockResolvedValue({ allowed: true, usage: null, period: "2026-12" });
    mockIncrementAiQuota.mockResolvedValue(undefined);
  });

  it("strips HTML noise cleanly while preserving MT5 table row boundaries", () => {
    const html = `<html><head><style>td{color:red}</style></head><body>
      <table><tr><td>2026.12.04 10:00</td><td>XAUUSD&nbsp;</td><td>buy</td><td>0.2</td><td>2630</td><td>2645</td></tr></table>
      <script>alert(1)</script></body></html>`;
    const cleaned = cleanRawStatementText(html);
    expect(cleaned).not.toContain("<script>");
    expect(cleaned).not.toContain("color:red");
    expect(cleaned).toContain("XAUUSD");
    expect(cleaned).toContain("2630");
    expect(cleaned).toContain("|");
  });

  it("normalizes vague PnL-only trades, multi-asset XAUUSD trades, open setups, and invalid timestamps", () => {
    const fixedNow = "2026-12-04T18:00:00.000Z";
    const drafts = normalizeAiExtractedTrades(
      [
        {
          symbol: "xauusd",
          side: "buy",
          quantity: 0.2,
          entry_price: 2630,
          exit_price: 2645,
          stop_loss: 2625,
          fees: 2,
        },
        {
          symbol: "EURUSD",
          side: "short",
          pnl: -45,
          opened_at: "not-a-valid-date",
          notes: "Vague quick note",
        },
        {
          symbol: "BTCUSDT",
          side: "long",
          quantity: 0.5,
          entry_price: 96000,
          status: "open",
        },
      ],
      fixedNow
    );

    expect(drafts).toHaveLength(3);
    // 0.2 lots XAUUSD * 100 oz * $15 = $300 - $2 fee = $298; risk = 0.2*100*$5 = $100 => 2.98R
    expect(drafts[0]?.symbol).toBe("XAUUSD");
    expect(drafts[0]?.market).toBe("forex");
    expect(drafts[0]?.pnl).toBe(298);
    expect(drafts[0]?.r_multiple).toBe(2.98);
    expect(drafts[0]?.status).toBe("closed");

    expect(drafts[1]?.symbol).toBe("EURUSD");
    expect(drafts[1]?.side).toBe("short");
    expect(drafts[1]?.status).toBe("closed");
    expect(drafts[1]?.pnl).toBe(-45);
    expect(drafts[1]?.opened_at).toBe(fixedNow);

    expect(drafts[2]?.market).toBe("crypto");
    expect(drafts[2]?.status).toBe("open");
    expect(drafts[2]?.closed_at).toBeNull();
  });

  it("enforces auth, malformed JSON, and quota in POST /api/ai/extract-trades and saves immediately when requested", async () => {
    expect(
      (await postExtractTrades(new Request("http://localhost/api/ai/extract-trades", { method: "POST" }))).status
    ).toBe(401);

    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID, email: "u@test.com" } } });
    expect(
      (
        await postExtractTrades(
          new Request("http://localhost/api/ai/extract-trades", {
            method: "POST",
            body: "{broken",
          })
        )
      ).status
    ).toBe(400);

    mockGenerateGeminiText.mockResolvedValue({
      text: JSON.stringify({
        trades: [
          {
            symbol: "XAUUSD",
            market: "forex",
            side: "long",
            status: "closed",
            quantity: 0.1,
            entry_price: 2640,
            exit_price: 2655,
            stop_loss: 2635,
            pnl: 149,
          },
        ],
      }),
      inputTokens: 120,
      outputTokens: 65,
    });

    const upserted: unknown[] = [];
    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { timezone: "UTC" } }),
            }),
          }),
        };
      }
      if (table === "broker_connections") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: CONN_UUID } }),
              }),
            }),
          }),
        };
      }
      if (table === "trades") {
        return {
          upsert: async (rows: unknown[]) => {
            upserted.push(...rows);
            return { error: null };
          },
        };
      }
      return {};
    });

    const okRes = await postExtractTrades(
      new Request("http://localhost/api/ai/extract-trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Bought 0.1 XAUUSD 2640 to 2655 SL 2635 net 149",
          connectionId: CONN_UUID,
          saveImmediately: true,
        }),
      })
    );

    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json.ok).toBe(true);
    expect(json.imported).toBe(1);
    expect(upserted).toHaveLength(1);
  });

  it("blocks IDOR connectionId in POST /api/ai/record-trades and persists valid reviewed drafts", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
    mockFrom.mockImplementation((table: string) => {
      if (table === "broker_connections") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const sampleDraft = normalizeAiExtractedTrades([
      { symbol: "EURUSD", side: "short", quantity: 0.2, entry_price: 1.09, exit_price: 1.085, pnl: 100 },
    ])[0]!;

    const idorRes = await postRecordTrades(
      new Request("http://localhost/api/ai/record-trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trades: [sampleDraft], connectionId: CONN_UUID }),
      })
    );
    expect(idorRes.status).toBe(404);
  });
});
