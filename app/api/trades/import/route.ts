import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ensureUserProfile } from "@/lib/supabase/profile";
import { canAddTrades, getMonthStartIso, PLAN_LIMITS } from "@/lib/plans/limits";
import type { PlanType } from "@/types/database";

const rowSchema = z.object({
  market: z.enum(["stocks", "forex", "crypto", "futures", "options", "other"]),
  symbol: z.string().min(1).max(24),
  side: z.enum(["long", "short"]),
  status: z.enum(["open", "closed"]),
  quantity: z.number().finite().positive(),
  entry_price: z.number().finite().positive(),
  exit_price: z.number().finite().positive().nullable(),
  fees: z.number().finite().min(0),
  pnl: z.number().finite().nullable(),
  opened_at: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid opened_at"),
  closed_at: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid closed_at").nullable(),
  external_id: z.string().min(1),
  source: z.string().default("csv"),
});

const importRequestSchema = z.object({
  rows: z.array(rowSchema).min(1).max(5000),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
  const parsed = importRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid import payload" }, { status: 400 });
  }

  await ensureUserProfile(supabase, user);

  const { data: profile } = await supabase
    .from("profiles")
    .select("plan")
    .eq("id", user.id)
    .single();
  const plan: PlanType = profile?.plan === "pro" ? "pro" : "free";
  const maxRows = PLAN_LIMITS[plan].csvMaxRows;

  if (parsed.data.rows.length > maxRows) {
    return NextResponse.json(
      {
        error: `Your ${plan} plan supports up to ${maxRows} rows per CSV import. Upgrade to Pro for up to 5,000 rows.`,
        upgradeRequired: true,
      },
      { status: 402 }
    );
  }

  const { count: existingCount } = await supabase
    .from("trades")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", getMonthStartIso());

  const externalIds = parsed.data.rows.map((r) => r.external_id);
  const { data: existingRows } = await supabase
    .from("trades")
    .select("external_id")
    .eq("user_id", user.id)
    .in("external_id", externalIds);

  const existingSet = new Set((existingRows ?? []).map((r) => r.external_id));
  const seenInBatch = new Set<string>();
  const uniqueNewRows = [];
  let skippedDuplicates = 0;

  for (const r of parsed.data.rows) {
    if (existingSet.has(r.external_id) || seenInBatch.has(r.external_id)) {
      skippedDuplicates += 1;
      continue;
    }
    seenInBatch.add(r.external_id);
    uniqueNewRows.push({ ...r, user_id: user.id });
  }

  const limitCheck = canAddTrades(plan, existingCount ?? 0, uniqueNewRows.length);
  if (!limitCheck.allowed) {
    return NextResponse.json(
      {
        error: `This import adds ${uniqueNewRows.length} trades, exceeding your Free plan limit (${limitCheck.remaining} remaining this month).`,
        upgradeRequired: true,
      },
      { status: 402 }
    );
  }

  const BATCH_SIZE = 250;
  let imported = 0;
  let failed = 0;

  for (let i = 0; i < uniqueNewRows.length; i += BATCH_SIZE) {
    const batch = uniqueNewRows.slice(i, i + BATCH_SIZE);
    const { error } = await supabase
      .from("trades")
      .upsert(batch, { onConflict: "user_id,external_id", ignoreDuplicates: true });

    if (error) {
      failed += batch.length;
    } else {
      imported += batch.length;
    }
  }

  return NextResponse.json({ imported, skippedDuplicates, failed });
}
