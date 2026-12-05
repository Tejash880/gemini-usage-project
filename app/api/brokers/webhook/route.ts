import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/server";
import { normalizeExternalTrade } from "@/lib/brokers/adapters";
import type { BrokerPlatform } from "@/lib/brokers/catalog";

const webhookTradeSchema = z.object({
  externalId: z.string().min(1),
  symbol: z.string().min(1).max(24),
  side: z.string().min(1),
  quantity: z.coerce.number().positive(),
  entryPrice: z.coerce.number().positive(),
  exitPrice: z.coerce.number().positive().nullable().optional(),
  stopLoss: z.coerce.number().positive().nullable().optional(),
  takeProfit: z.coerce.number().positive().nullable().optional(),
  fees: z.coerce.number().min(0).default(0),
  pnl: z.coerce.number().nullable().optional(),
  openedAt: z.string(),
  closedAt: z.string().nullable().optional(),
});

const payloadSchema = z.object({
  trades: z.array(webhookTradeSchema).min(1).max(500),
});

export async function POST(request: Request) {
  const token = request.headers.get("x-edgelog-token");
  if (!token) return NextResponse.json({ error: "Missing x-edgelog-token header" }, { status: 401 });

  const admin = createAdminClient();
  const { data: conn } = await admin
    .from("broker_connections")
    .select("id, user_id, platform")
    .eq("webhook_token", token)
    .single();

  if (!conn) return NextResponse.json({ error: "Invalid webhook token" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = payloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid webhook payload" }, { status: 400 });
  }

  const rows = parsed.data.trades.map((t) => ({
    ...normalizeExternalTrade(t, conn.platform as BrokerPlatform, conn.id),
    user_id: conn.user_id,
    connection_id: conn.id,
  }));

  const { error } = await admin
    .from("trades")
    .upsert(rows, { onConflict: "user_id,external_id", ignoreDuplicates: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await admin
    .from("broker_connections")
    .update({ status: "connected", last_synced_at: new Date().toISOString(), last_error: null })
    .eq("id", conn.id);

  return NextResponse.json({ ok: true, received: rows.length });
}
