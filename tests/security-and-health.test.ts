import { beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeRedirectPath } from "@/lib/utils/redirect";
import { validateServerEnv } from "@/lib/utils/env";

const { mockAdminFrom, mockGetUser } = vi.hoisted(() => ({
  mockAdminFrom: vi.fn(),
  mockGetUser: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: () => ({
    from: mockAdminFrom,
  }),
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    from: mockAdminFrom,
  }),
}));

vi.mock("@/lib/supabase/profile", () => ({
  ensureUserProfile: vi.fn().mockResolvedValue({ display_name: "Tester", plan: "pro" }),
}));

import { GET as getHealth } from "@/app/api/health/route";
import { deleteTradesAction } from "@/app/(app)/trades/actions";

describe("Security: Open Redirects, Env Readiness & Health Check", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon_key_valid_length";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service_role_valid_length";
    process.env.BROKER_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  it("blocks protocol-relative, backslash, CRLF, and external open-redirect vectors", () => {
    expect(sanitizeRedirectPath("/trades")).toBe("/trades");
    expect(sanitizeRedirectPath("/connections?tab=mt5")).toBe("/connections?tab=mt5");
    expect(sanitizeRedirectPath("//evil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("/\\evil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("https://evil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("/\nevil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath(null, "/login")).toBe("/login");
  });

  it("validates required server env variables cleanly", () => {
    expect(validateServerEnv().ok).toBe(true);
    const prev = process.env.BROKER_ENCRYPTION_KEY;
    delete process.env.BROKER_ENCRYPTION_KEY;
    const status = validateServerEnv();
    expect(status.ok).toBe(false);
    expect(status.missing).toContain("BROKER_ENCRYPTION_KEY");
    process.env.BROKER_ENCRYPTION_KEY = prev;
  });

  it("/api/health returns 200 when DB is reachable and 503 when degraded or misconfigured", async () => {
    mockAdminFrom.mockReturnValue({
      select: () => ({
        limit: async () => ({ error: null }),
      }),
    });
    const okRes = await getHealth();
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.ok).toBe(true);
    expect(okBody.status).toBe("healthy");
    expect(okBody.dbConnected).toBe(true);

    mockAdminFrom.mockReturnValue({
      select: () => ({
        limit: async () => ({ error: { message: "db connection refused" } }),
      }),
    });
    const degRes = await getHealth();
    expect(degRes.status).toBe(503);
    expect((await degRes.json()).status).toBe("degraded");
  });

  it("rejects malformed non-UUID trade IDs cleanly in deleteTradesAction", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "3abfe3a3-f49f-4bc4-b16a-6bd50aaade5b" } } });
    const res = await deleteTradesAction(["not-a-uuid"]);
    expect(res).toEqual({ ok: false, error: "Invalid trade selection." });
  });
});
