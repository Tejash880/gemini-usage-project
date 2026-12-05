import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ensureUserProfile } from "@/lib/supabase/profile";

const draftSchema = z.object({
  market: z.enum(["stocks", "forex", "crypto", "futures", "options", "other"]),
  symbol: z.string().trim().min(1).max(24).transform((s) => s.toUpperCase()),
  side: z.enum(["long", "short"]),
  status: z.enum(["open", "closed"]),
  quantity: z.coerce.number().finite().positive(),
  entry_price: z.coerce.number().finite().positive(),
  exit_price: z.coerce.number().finite().positive().nullable().optional(),
  stop_loss: z.coerce.number().finite().positive().nullable().optional(),
  take_profit: z.coerce.number().finite().positive().nullable().optional(),
  fees: z.coerce.number().finite().min(0).default(0),
  pnl: z.coerce.number().finite().nullable().optional(),
  r_multiple: z.coerce.number().finite().nullable().optional(),
  opened_at: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid opened_at"),
  closed_at: z
    .string()
    .refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid closed_at")
    .nullable()
    .optional(),
  notes: z.string().max(1000).nullable().optional(),
  external_id: z.string().min(1).max(120),
  source: z.string().max(40).default("ai_extract"),
});

const payloadSchema = z.object({
  trades: z.array(draftSchema).min(1).max(200),
  connectionId: z.string().uuid().nullable().optional(),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = payloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid trades payload" }, { status: 400 });
  }

  await ensureUserProfile(supabase, user);

  let verifiedConnId: string | null = null;
  if (parsed.data.connectionId) {
    const { data: conn } = await supabase
      .from("broker_connections")
      .select("id")
      .eq("id", parsed.data.connectionId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!conn) {
      return NextResponse.json({ error: "Selected broker connection not found." }, { status: 404 });
    }
    verifiedConnId = conn.id;
  }

  const rows = parsed.data.trades.map((t) => ({
    ...t,
    exit_price: t.exit_price ?? null,
    stop_loss: t.stop_loss ?? null,
    take_profit: t.take_profit ?? null,
    pnl: t.pnl ?? null,
    r_multiple: t.r_multiple ?? null,
    closed_at: t.status === "open" ? null : t.closed_at ?? t.opened_at,
    notes: t.notes ?? null,
    user_id: user.id,
    connection_id: verifiedConnId,
  }));

  const { error } = await supabase
    .from("trades")
    .upsert(rows, { onConflict: "user_id,external_id", ignoreDuplicates: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  revalidatePath("/trades");
  revalidatePath("/dashboard");
  revalidatePath("/reports");
  revalidatePath("/playbooks");

  return NextResponse.json({ ok: true, imported: rows.length });
}
