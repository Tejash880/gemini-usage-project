import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ensureUserProfile } from "@/lib/supabase/profile";
import { extractTradesFromTextWithAi } from "@/lib/ai/extract-trades";
import { checkAiQuota, incrementAiQuota } from "@/lib/ai/gemini";
import { checkRateLimit } from "@/lib/utils/rate-limit";

const requestSchema = z.object({
  text: z.string().trim().min(3, "Please paste trade data or describe your trades.").max(50_000),
  connectionId: z.string().uuid().nullable().optional(),
  saveImmediately: z.boolean().optional().default(false),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = checkRateLimit(`ai:${user.id}`, 10, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded (10 requests/min)." }, { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }

  const quota = await checkAiQuota(user.id, "chat");
  if (!quota.allowed) return NextResponse.json({ error: quota.message }, { status: quota.status });

  await ensureUserProfile(supabase, user);
  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", user.id)
    .maybeSingle();

  try {
    const result = await extractTradesFromTextWithAi({
      rawText: parsed.data.text,
      userId: user.id,
      timezone: profile?.timezone ?? "UTC",
    });

    await incrementAiQuota(user.id, "chat", quota.period, quota.usage);

    if (result.trades.length === 0) {
      return NextResponse.json(
        { error: "No recognizable trades were found in that text. Include at least a symbol and side or P&L." },
        { status: 422 }
      );
    }

    let imported = 0;
    if (parsed.data.saveImmediately) {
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

      const rows = result.trades.map((t) => ({
        ...t,
        user_id: user.id,
        connection_id: verifiedConnId,
      }));
      const { error } = await supabase
        .from("trades")
        .upsert(rows, { onConflict: "user_id,external_id", ignoreDuplicates: true });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      imported = rows.length;
    }

    return NextResponse.json({
      ok: true,
      trades: result.trades,
      imported,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not extract trades with AI.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
