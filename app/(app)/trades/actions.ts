"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ensureUserProfile } from "@/lib/supabase/profile";
import { tradeInputSchema } from "@/lib/validation/trade";
import {
  calculateGrossPnl,
  calculateNetPnl,
  calculateRiskPerTrade,
  calculateRMultiple,
} from "@/lib/metrics/trade-math";
import { canAddTrades, getMonthStartIso } from "@/lib/plans/limits";
import type { PlanType, TagKind } from "@/types/database";

export async function saveTradeAction(
  rawInput: unknown,
  tradeId?: string
): Promise<{ ok: true; id: string } | { ok: false; error: string; upgradeRequired?: boolean }> {
  const parsed = tradeInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Validation failed" };
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Unauthorized" };

  await ensureUserProfile(supabase, user);

  if (!tradeId) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("plan")
      .eq("id", user.id)
      .single();

    const plan: PlanType = profile?.plan === "pro" ? "pro" : "free";
    const { count } = await supabase
      .from("trades")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .gte("created_at", getMonthStartIso());

    const check = canAddTrades(plan, count ?? 0, 1);
    if (!check.allowed) {
      return {
        ok: false,
        error: `Free plan limit reached (${check.limit} trades/month). Upgrade to Pro for unlimited trades.`,
        upgradeRequired: true,
      };
    }
  }

  const d = parsed.data;
  let pnl: number | null = d.pnl;
  if (!d.manual_pnl_override) {
    if (d.status === "closed" && d.exit_price !== null) {
      pnl = calculateNetPnl(
        calculateGrossPnl({
          symbol: d.symbol,
          market: d.market,
          side: d.side,
          entryPrice: d.entry_price,
          exitPrice: d.exit_price,
          quantity: d.quantity,
        }),
        d.fees
      );
    } else {
      pnl = null;
    }
  }

  const risk = calculateRiskPerTrade({
    symbol: d.symbol,
    market: d.market,
    entryPrice: d.entry_price,
    stopLoss: d.stop_loss,
    quantity: d.quantity,
  });
  const rMultiple = pnl !== null ? calculateRMultiple(pnl, risk) : null;

  const row = {
    user_id: user.id,
    market: d.market,
    symbol: d.symbol,
    side: d.side,
    status: d.status,
    quantity: d.quantity,
    entry_price: d.entry_price,
    exit_price: d.exit_price,
    stop_loss: d.stop_loss,
    take_profit: d.take_profit,
    fees: d.fees,
    pnl,
    r_multiple: rMultiple,
    opened_at: new Date(d.opened_at).toISOString(),
    closed_at: d.status === "open" ? null : d.closed_at ? new Date(d.closed_at).toISOString() : null,
    notes: d.notes || null,
    lessons: d.lessons || null,
    rating: d.rating,
  };

  let savedId = tradeId;
  if (tradeId) {
    const { data: updated, error } = await supabase
      .from("trades")
      .update(row)
      .eq("id", tradeId)
      .eq("user_id", user.id)
      .select("id")
      .maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (!updated) return { ok: false, error: "Trade not found" };
    savedId = updated.id;
  } else {
    const { data: inserted, error } = await supabase
      .from("trades")
      .insert(row)
      .select("id")
      .single();
    if (error || !inserted) return { ok: false, error: error?.message ?? "Insert failed" };
    savedId = inserted.id;
  }

  if (savedId) {
    await supabase.from("trade_tags").delete().eq("trade_id", savedId);
    if (d.tag_ids.length > 0) {
      const { error: tagErr } = await supabase
        .from("trade_tags")
        .insert(d.tag_ids.map((tag_id) => ({ trade_id: savedId, tag_id })));
      if (tagErr) return { ok: false, error: tagErr.message };
    }
  }

  revalidatePath("/trades");
  revalidatePath(`/trades/${savedId}`);
  revalidatePath("/dashboard");
  revalidatePath("/reports");
  revalidatePath("/progress");
  return { ok: true, id: savedId! };
}

export async function deleteTradesAction(ids: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  if (ids.length === 0) return { ok: true };
  const validIds = z.array(z.string().uuid()).min(1).max(500).safeParse(ids);
  if (!validIds.success) return { ok: false, error: "Invalid trade selection." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Unauthorized" };

  await ensureUserProfile(supabase, user);

  const { error } = await supabase.from("trades").delete().in("id", validIds.data).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/trades");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function createTagAction(input: {
  name: string;
  kind: TagKind;
  color: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const name = input.name.trim();
  if (!name || name.length > 40) return { ok: false, error: "Tag name must be 1–40 characters." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Unauthorized" };

  await ensureUserProfile(supabase, user);

  const { error } = await supabase.from("tags").insert({
    user_id: user.id,
    name,
    kind: input.kind,
    color: input.color,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/settings");
  revalidatePath("/trades");
  return { ok: true };
}

export async function updateTagAction(input: {
  id: string;
  name: string;
  color: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const name = input.name.trim();
  if (!name || name.length > 40) return { ok: false, error: "Tag name must be 1–40 characters." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Unauthorized" };

  await ensureUserProfile(supabase, user);

  const { error } = await supabase
    .from("tags")
    .update({ name, color: input.color })
    .eq("id", input.id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/settings");
  revalidatePath("/trades");
  return { ok: true };
}

export async function deleteTagAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Unauthorized" };

  await ensureUserProfile(supabase, user);

  const { error } = await supabase.from("tags").delete().eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/settings");
  revalidatePath("/trades");
  return { ok: true };
}
