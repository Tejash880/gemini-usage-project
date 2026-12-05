import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  checkAiQuota,
  COACH_SYSTEM_PROMPT,
  generateGeminiText,
  getFastModel,
  incrementAiQuota,
  logAiTokenUsage,
  sanitizeUserText,
} from "@/lib/ai/gemini";
import { checkRateLimit } from "@/lib/utils/rate-limit";
import { computeDashboardMetrics } from "@/lib/metrics";
import type { Trade } from "@/types/database";

const reqSchema = z.object({ tradeId: z.string().uuid() });

const reviewSchema = z.object({
  summary: z.string().min(1),
  what_went_well: z.array(z.string()).min(1),
  what_to_improve: z.array(z.string()).min(1),
  risk_assessment: z.string().min(1),
  emotion_notes: z.string().min(1),
  score: z.number().int().min(1).max(10),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = checkRateLimit(`ai:${user.id}`, 10, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded (10 requests/min)." }, { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = reqSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid tradeId" }, { status: 400 });

  const [{ data: trade }, { data: recentTrades }] = await Promise.all([
    supabase.from("trades").select("*, trade_tags(tags(name, kind))").eq("id", parsed.data.tradeId).eq("user_id", user.id).single(),
    supabase.from("trades").select("*").eq("user_id", user.id).eq("status", "closed").order("closed_at", { ascending: false }).limit(20),
  ]);

  if (!trade) return NextResponse.json({ error: "Trade not found" }, { status: 404 });

  const quota = await checkAiQuota(user.id, "review");
  if (!quota.allowed) return NextResponse.json({ error: quota.message }, { status: quota.status });

  const recentMetrics = computeDashboardMetrics((recentTrades ?? []) as unknown as Trade[]);
  const payload = {
    trade: {
      symbol: sanitizeUserText(trade.symbol, 24),
      market: trade.market,
      side: trade.side,
      status: trade.status,
      quantity: trade.quantity,
      entry_price: trade.entry_price,
      exit_price: trade.exit_price,
      stop_loss: trade.stop_loss,
      take_profit: trade.take_profit,
      pnl: trade.pnl,
      r_multiple: trade.r_multiple,
      rating: trade.rating,
      notes: sanitizeUserText(trade.notes, 600),
      lessons: sanitizeUserText(trade.lessons, 400),
    },
    recent20Context: {
      totalTrades: recentMetrics.totalTrades,
      winRate: recentMetrics.winRate,
      netPnl: recentMetrics.netPnl,
      avgR: recentMetrics.avgRealizedR,
    },
  };

  const prompt = `Review this trade for process quality (score 1-10 for process, NOT outcome). Return ONLY valid JSON matching:
{"summary":"2 to 3 sentences","what_went_well":["..."],"what_to_improve":["..."],"risk_assessment":"...","emotion_notes":"...","score":1}

<journal_data>
${JSON.stringify(payload)}
</journal_data>`;

  let lastError = "Could not parse AI review. Please try again.";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await generateGeminiText({
        model: getFastModel(),
        systemPrompt: COACH_SYSTEM_PROMPT,
        userPrompt: prompt,
        maxOutputTokens: 2000,
        responseMimeType: "application/json",
      });

      logAiTokenUsage("review-trade", user.id, res.inputTokens, res.outputTokens);
      const jsonMatch = res.text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) continue;

      const validated = reviewSchema.safeParse(JSON.parse(jsonMatch[0]));
      if (validated.success) {
        await Promise.all([
          supabase.from("trades").update({ ai_review: validated.data }).eq("id", trade.id).eq("user_id", user.id),
          incrementAiQuota(user.id, "review", quota.period, quota.usage),
        ]);
        return NextResponse.json({ review: validated.data });
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : lastError;
    }
  }

  return NextResponse.json({ error: lastError }, { status: 502 });
}
