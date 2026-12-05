import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { validateServerEnv } from "@/lib/utils/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();
  const envStatus = validateServerEnv();

  if (!envStatus.ok) {
    return NextResponse.json(
      {
        ok: false,
        status: "misconfigured",
        missingEnvCount: envStatus.missing.length,
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }

  try {
    const admin = createAdminClient();
    const { error } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .limit(1);

    const dbLatencyMs = Date.now() - startedAt;
    if (error) {
      return NextResponse.json(
        {
          ok: false,
          status: "degraded",
          dbConnected: false,
          dbLatencyMs,
          timestamp: new Date().toISOString(),
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        status: "healthy",
        dbConnected: true,
        dbLatencyMs,
        integrations: envStatus.integrations,
        timestamp: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        status: "unhealthy",
        dbConnected: false,
        dbLatencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
