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
import { computeTradingForensics } from "@/lib/ai/forensics";
import type { Tag, Trade } from "@/types/database";

const patternsResponseSchema = z.object({
  findings: z
    .array(
      z.object({
        title: z.string().min(1),
        evidence: z.string().min(1),
        severity: z.enum(["low", "medium", "high"]),
        suggested_rule: z.string().min(1),
      })
    )
    .min(1)
    .max(7),
});

const GEMINI_PATTERNS_SCHEMA = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          evidence: { type: "string" },
          severity: { type: "string", enum: ["low", "medium", "high"] },
          suggested_rule: { type: "string" },
        },
        required: ["title", "evidence", "severity", "suggested_rule"],
      },
    },
  },
  required: ["findings"],
};

function parseJsonObjectSafely(raw: string): unknown | null {
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    if (start === -1) return null;
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = start; i < cleaned.length; i++) {
      const ch = cleaned[i]!;
      if (inString) {
        if (escape) escape = false;
        else if (ch === "\\") escape = true;
        else if (ch === '"') inString = false;
      } else {
        if (ch === '"') inString = true;
        else if (ch === "{") depth += 1;
        else if (ch === "}") {
          depth -= 1;
          if (depth === 0) {
            try {
              return JSON.parse(cleaned.slice(start, i + 1));
            } catch {
              return null;
            }
          }
        }
      }
    }
    return null;
  }
}

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = checkRateLimit(`ai:${user.id}`, 10, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded (10 requests/min)." }, { status: 429 });

  const [{ data: profile }, { data: tags }, { data: rawTrades }] = await Promise.all([
    supabase.from("profiles").select("timezone, starting_balance").eq("id", user.id).single(),
    supabase.from("tags").select("*").eq("user_id", user.id),
    supabase.from("trades").select("*, trade_tags(tag_id)").eq("user_id", user.id).eq("status", "closed").order("closed_at", { ascending: false }).limit(500),
  ]);

  const tagMap = new Map<string, Tag>((tags ?? []).map((t) => [t.id, t as Tag]));
  const trades: Trade[] = (rawTrades ?? []).map((r) => ({
    ...(r as unknown as Trade),
    tags: ((r.trade_tags as { tag_id: string }[] | null) ?? [])
      .map((l) => tagMap.get(l.tag_id))
      .filter((x): x is Tag => Boolean(x)),
  }));

  if (trades.length < 5) {
    return NextResponse.json({ error: "Log at least 5 closed trades before running pattern detection." }, { status: 400 });
  }

  const quota = await checkAiQuota(user.id, "patterns");
  if (!quota.allowed) return NextResponse.json({ error: quota.message }, { status: quota.status });

  const metrics = computeDashboardMetrics(trades, {
    startingBalance: Number(profile?.starting_balance ?? 0),
    timezone: profile?.timezone ?? "UTC",
  });

  const condensedRecent = trades.slice(0, 100).map((t) => ({
    s: sanitizeUserText(t.symbol, 16),
    m: t.market,
    side: t.side,
    pnl: t.pnl,
    r: t.r_multiple,
    tags: (t.tags ?? []).map((tg) => sanitizeUserText(tg.name, 24)),
  }));

  const forensics = computeTradingForensics(trades, {
    startingBalance: Number(profile?.starting_balance ?? 0),
    timezone: profile?.timezone ?? "UTC",
  });

  const aggregates = {
    totalTrades: metrics.totalTrades,
    winRate: metrics.winRate,
    expectancy: metrics.expectancy,
    afterLossWinRate: metrics.afterLossWinRate,
    afterLossTrades: metrics.afterLossTrades,
    byWeekday: metrics.byWeekday,
    byHour: metrics.byHour,
    topSymbols: metrics.topSymbols,
    bottomSymbols: metrics.bottomSymbols,
    byStrategy: metrics.byStrategy,
    byEmotion: metrics.byEmotion,
    byMistake: metrics.byMistake,
  };

  let lastError = "Could not parse patterns response.";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await generateGeminiText({
        model: getFastModel(),
        systemPrompt: COACH_SYSTEM_PROMPT,
        userPrompt: `Analyze these pre-computed trading statistics and condensed recent trades. Return 3 to 7 concrete findings grounded strictly in the journal numbers.

<journal_data>
${JSON.stringify({ forensics, aggregates, recentTrades: condensedRecent })}
</journal_data>`,
        maxOutputTokens: 3000,
        responseMimeType: "application/json",
        responseSchema: GEMINI_PATTERNS_SCHEMA,
      });

      logAiTokenUsage("patterns", user.id, res.inputTokens, res.outputTokens);
      const parsedJson = parseJsonObjectSafely(res.text);
      if (!parsedJson) continue;

      const validated = patternsResponseSchema.safeParse(parsedJson);
      if (validated.success) {
        await incrementAiQuota(user.id, "patterns", quota.period, quota.usage);
        return NextResponse.json(validated.data);
      }
      lastError = "Invalid pattern structure from AI.";
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Pattern analysis failed.";
    }
  }

  return NextResponse.json({ error: lastError }, { status: 502 });
}
