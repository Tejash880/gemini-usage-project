import { beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret } from "@/lib/brokers/crypto";
import { decodeMtSecret } from "@/lib/brokers/adapters";

const {
  mockGetUser,
  mockGetRequestUser,
  mockFrom,
  mockAdminFrom,
  mockProvisionMetaApiAccount,
  mockDeleteMetaApiAccount,
  mockFetchAdapterSyncBundle,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockGetRequestUser: vi.fn(),
  mockFrom: vi.fn(),
  mockAdminFrom: vi.fn(),
  mockProvisionMetaApiAccount: vi.fn(),
  mockDeleteMetaApiAccount: vi.fn(),
  mockFetchAdapterSyncBundle: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  }),
  getRequestUser: mockGetRequestUser,
  createAdminClient: () => ({
    from: mockAdminFrom,
  }),
}));

vi.mock("@/lib/supabase/profile", () => ({
  ensureUserProfile: vi.fn().mockResolvedValue({ display_name: "Tester", plan: "pro" }),
}));

vi.mock("@/lib/brokers/adapters", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/brokers/adapters")>();
  return {
    ...actual,
    provisionMetaApiAccount: mockProvisionMetaApiAccount,
    deleteMetaApiAccount: mockDeleteMetaApiAccount,
    fetchAdapterSyncBundle: mockFetchAdapterSyncBundle,
  };
});

import { GET as getConnections, POST as postConnection } from "@/app/api/brokers/connections/route";
import { DELETE as deleteConnection } from "@/app/api/brokers/connections/[id]/route";
import { GET as getEaScript } from "@/app/api/brokers/ea/route";
import { POST as postSync } from "@/app/api/brokers/sync/route";
import { POST as postWebhook } from "@/app/api/brokers/webhook/route";
import { POST as postImportTrades } from "@/app/api/trades/import/route";
import { GET as getExportCsv } from "@/app/api/account/export/route";
import { GET as getCandles } from "@/app/api/charts/candles/route";
import { GET as getCronReports } from "@/app/api/cron/weekly-reports/route";
import { saveTradeAction, updateTagAction } from "@/app/(app)/trades/actions";

const USER = { id: "3abfe3a3-f49f-4bc4-b16a-6bd50aaade5b", email: "tester@edgelog.test" };
const CONN_UUID = "9a5b5a11-e112-4c4f-a184-fdb2479fa70f";

function createQueryChain(terminalResult: unknown) {
  const chain: Record<string, unknown> = {};
  const methods = ["select", "insert", "update", "upsert", "delete", "eq", "not", "like", "in", "gte", "order"];
  for (const m of methods) {
    chain[m] = vi.fn(() => chain);
  }
  chain.single = vi.fn().mockResolvedValue(terminalResult);
  chain.maybeSingle = vi.fn().mockResolvedValue(terminalResult);
  chain.then = (resolve: (val: unknown) => void) => Promise.resolve(terminalResult).then(resolve);
  return chain;
}

describe("Integration Tests: Route Auth, Validation, Security & Broker Endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.BROKER_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    process.env.CRON_SECRET = "cron-secret-123";
    mockGetUser.mockResolvedValue({ data: { user: null } });
    mockGetRequestUser.mockResolvedValue({
      supabase: { auth: { getUser: mockGetUser }, from: mockFrom },
      user: null,
    });
  });

  it("blocks unauthenticated callers with 401 across all protected routes", async () => {
    expect((await getConnections()).status).toBe(401);
    expect((await postConnection(new Request("http://localhost/api/brokers/connections", { method: "POST" }))).status).toBe(401);
    expect(
      (
        await deleteConnection(new Request("http://localhost/api/brokers/connections/1"), {
          params: Promise.resolve({ id: CONN_UUID }),
        })
      ).status
    ).toBe(401);
    expect((await getEaScript(new Request(`http://localhost/api/brokers/ea?connectionId=${CONN_UUID}`))).status).toBe(401);
    expect((await postSync(new Request("http://localhost/api/brokers/sync", { method: "POST" }))).status).toBe(401);
    expect((await postImportTrades(new Request("http://localhost/api/trades/import", { method: "POST" }))).status).toBe(401);
    expect((await getExportCsv()).status).toBe(401);
    expect((await getCandles(new Request(`http://localhost/api/charts/candles?tradeId=${CONN_UUID}`))).status).toBe(401);
    expect((await getCronReports(new Request("http://localhost/api/cron/weekly-reports"))).status).toBe(401);
  });

  it("validates UUID params cleanly instead of leaking Postgres syntax errors", async () => {
    mockGetUser.mockResolvedValue({ data: { user: USER } });
    mockGetRequestUser.mockResolvedValue({
      supabase: { auth: { getUser: mockGetUser }, from: mockFrom },
      user: USER,
    });

    const delRes = await deleteConnection(new Request("http://localhost/api/brokers/connections/bad-id"), {
      params: Promise.resolve({ id: "bad-id" }),
    });
    expect(delRes.status).toBe(400);

    const eaRes = await getEaScript(new Request("http://localhost/api/brokers/ea?connectionId=bad-id"));
    expect(eaRes.status).toBe(400);

    const candleRes = await getCandles(new Request("http://localhost/api/charts/candles?tradeId=bad-id"));
    expect(candleRes.status).toBe(400);
  });

  it("accepts 2600+ char multi-scoped MetaApi tokens, encrypts credentials, and strips secrets from API response", async () => {
    mockGetUser.mockResolvedValue({ data: { user: USER } });
    const longJwt = "eyJhbGciOiJSUzUxMiJ9." + "A".repeat(2600) + ".sig";
    mockProvisionMetaApiAccount.mockResolvedValue("metaapi-acc-99");

    const capture: { row: Record<string, unknown> | null } = { row: null };
    let callCount = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === "broker_connections") {
        callCount += 1;
        if (callCount === 1) {
          return createQueryChain({ data: null });
        }
        return {
          insert: (payload: Record<string, unknown>) => {
            capture.row = payload;
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id: CONN_UUID,
                    label: payload.label,
                    platform: payload.platform,
                    firm_name: payload.firm_name,
                    account_login: payload.account_login,
                    server_name: payload.server_name,
                    auth_mode: payload.auth_mode,
                    webhook_token: "wh_tok_123",
                    status: payload.status,
                    last_synced_at: null,
                    last_error: null,
                    created_at: "2026-12-04T00:00:00Z",
                  },
                  error: null,
                }),
              }),
            };
          },
        };
      }
      return createQueryChain({ data: null });
    });

    const res = await postConnection(
      new Request("http://localhost/api/brokers/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: "FundingPips #21228880",
          platform: "mt5",
          firmName: "FundingPips",
          accountLogin: "21228880",
          serverName: "FundingPips-SIM1",
          secret: "9*MR!OUZe",
          metaApiToken: longJwt,
        }),
      })
    );

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.provisioned).toBe(true);
    expect(json.connection.hasCustomMetaApiToken).toBe(true);
    expect(json.connection.encrypted_secret).toBeUndefined();

    expect(mockProvisionMetaApiAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        login: "21228880",
        investorPassword: "9*MR!OUZe",
        metaApiToken: longJwt,
      })
    );

    const decoded = decodeMtSecret(decryptSecret(String(capture.row?.encrypted_secret)));
    expect(decoded.investorPassword).toBe("9*MR!OUZe");
    expect(decoded.metaApiToken).toBe(longJwt);
  });

  it("downloads tailored .mq5 EA script for authorized user connection", async () => {
    mockGetRequestUser.mockResolvedValue({
      supabase: { from: mockFrom },
      user: USER,
    });
    mockFrom.mockReturnValue(
      createQueryChain({
        data: { id: CONN_UUID, label: "FundingPips #21228880", webhook_token: "tok_999" },
      })
    );

    const res = await getEaScript(new Request(`http://localhost:3000/api/brokers/ea?connectionId=${CONN_UUID}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain(".mq5");
    const script = await res.text();
    expect(script).toContain('input string EdgeLogWebhookUrl   = "http://localhost:3000/api/brokers/webhook";');
    expect(script).toContain('input string EdgeLogWebhookToken = "tok_999";');
  });

  it("handles malformed JSON in /api/trades/import with 400 and skips duplicates cleanly", async () => {
    mockGetUser.mockResolvedValue({ data: { user: USER } });

    const badJsonRes = await postImportTrades(
      new Request("http://localhost/api/trades/import", { method: "POST", body: "{not-json" })
    );
    expect(badJsonRes.status).toBe(400);

    let insertedBatches: unknown[] = [];
    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return createQueryChain({ data: { plan: "pro" } });
      if (table === "trades") {
        return {
          select: () => ({
            eq: () => ({
              gte: async () => ({ count: 0 }),
              in: async () => ({ data: [{ external_id: "dup-in-db" }] }),
            }),
          }),
          insert: (rows: unknown[]) => ({
            select: async () => {
              insertedBatches.push(...rows);
              return { data: rows.map((_, i) => ({ id: `id-${i}` })), error: null };
            },
          }),
          upsert: async (rows: unknown[]) => {
            insertedBatches.push(...rows);
            return { error: null };
          },
        };
      }
      return createQueryChain({ data: null });
    });

    const dupRes = await postImportTrades(
      new Request("http://localhost/api/trades/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: [
            {
              market: "forex",
              symbol: "EURUSD",
              side: "long",
              status: "closed",
              quantity: 0.1,
              entry_price: 1.08,
              exit_price: 1.09,
              fees: 0,
              pnl: 100,
              opened_at: "2026-12-01T10:00:00Z",
              closed_at: "2026-12-01T11:00:00Z",
              external_id: "dup-in-db",
            },
            {
              market: "forex",
              symbol: "XAUUSD",
              side: "short",
              status: "closed",
              quantity: 0.1,
              entry_price: 2620,
              exit_price: 2610,
              fees: 1,
              pnl: 99,
              opened_at: "2026-12-02T10:00:00Z",
              closed_at: "2026-12-02T11:00:00Z",
              external_id: "fresh-1",
            },
            {
              market: "forex",
              symbol: "XAUUSD",
              side: "short",
              status: "closed",
              quantity: 0.1,
              entry_price: 2620,
              exit_price: 2610,
              fees: 1,
              pnl: 99,
              opened_at: "2026-12-02T10:00:00Z",
              closed_at: "2026-12-02T11:00:00Z",
              external_id: "fresh-1",
            },
          ],
        }),
      })
    );

    expect(dupRes.status).toBe(200);
    const data = await dupRes.json();
    expect(data.imported).toBe(1);
    expect(data.skippedDuplicates).toBe(2);
    expect(insertedBatches).toHaveLength(1);
  });

  it("escapes CSV formula injection in /api/account/export and serializes JSON reviews", async () => {
    mockGetUser.mockResolvedValue({ data: { user: USER } });
    mockFrom.mockReturnValue(
      createQueryChain({
        data: [
          {
            id: "t1",
            symbol: "AAPL",
            pnl: -45.5,
            notes: "=CMD|'/C calc'!A0",
            ai_review: { score: 8, summary: "Clean" },
          },
        ],
      })
    );

    const res = await getExportCsv();
    expect(res.status).toBe(200);
    const csv = await res.text();
    expect(csv).toContain("'=CMD|'/C calc'!A0");
    expect(csv).toContain("-45.5");
    expect(csv).toContain('""score"":8');
  });

  it("authenticates MT5 EA webhook requests cleanly via x-edgelog-token", async () => {
    const missingHdr = await postWebhook(new Request("http://localhost/api/brokers/webhook", { method: "POST" }));
    expect(missingHdr.status).toBe(401);

    const upserted: unknown[] = [];
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "broker_connections") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { id: CONN_UUID, user_id: USER.id, platform: "mt5" } }),
            }),
          }),
          update: () => ({
            eq: async () => ({ error: null }),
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
      return createQueryChain({ data: null });
    });

    const okRes = await postWebhook(
      new Request("http://localhost/api/brokers/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-edgelog-token": "valid-ea-token",
        },
        body: JSON.stringify({
          trades: [
            {
              externalId: "ea-1001",
              symbol: "XAUUSD",
              side: "long",
              quantity: 0.2,
              entryPrice: 2630,
              exitPrice: 2640,
              fees: 2,
              pnl: 198,
              openedAt: "2026-12-04T09:00:00Z",
              closedAt: "2026-12-04T10:00:00Z",
            },
          ],
        }),
      })
    );

    expect(okRes.status).toBe(200);
    expect(upserted).toHaveLength(1);
  });

  it("protects unowned trade edits in saveTradeAction and validates tag length in updateTagAction", async () => {
    mockGetUser.mockResolvedValue({ data: { user: USER } });
    mockFrom.mockReturnValue(createQueryChain({ data: null, error: null }));

    const editRes = await saveTradeAction(
      {
        market: "forex",
        symbol: "EURUSD",
        side: "long",
        status: "closed",
        quantity: 0.1,
        entry_price: 1.08,
        exit_price: 1.09,
        opened_at: "2026-12-01T10:00:00Z",
        closed_at: "2026-12-01T11:00:00Z",
      },
      CONN_UUID
    );
    expect(editRes).toEqual({ ok: false, error: "Trade not found" });

    const tagRes = await updateTagAction({ id: CONN_UUID, name: "   ", color: "#fff" });
    expect(tagRes).toEqual({ ok: false, error: "Tag name must be 1–40 characters." });
  });
});
