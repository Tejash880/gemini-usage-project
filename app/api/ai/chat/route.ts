import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  checkAiQuota,
  COACH_SYSTEM_PROMPT,
  extractGeminiCandidateText,
  getFastModel,
  incrementAiQuota,
  openGeminiStream,
  sanitizeUserText,
} from "@/lib/ai/gemini";
import { checkRateLimit } from "@/lib/utils/rate-limit";
import { computeDashboardMetrics } from "@/lib/metrics";
import { computeTradingForensics } from "@/lib/ai/forensics";
import type { Trade } from "@/types/database";

const chatSchema = z.object({ message: z.string().trim().min(1).max(2000) });

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });

  const rl = checkRateLimit(`ai:${user.id}`, 10, 60_000);
  if (!rl.allowed) return new Response(JSON.stringify({ error: "Rate limit exceeded (10/min)." }), { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body." }), { status: 400 });
  }

  const parsed = chatSchema.safeParse(body);
  if (!parsed.success) return new Response(JSON.stringify({ error: "Invalid message" }), { status: 400 });

  const quota = await checkAiQuota(user.id, "chat");
  if (!quota.allowed) return new Response(JSON.stringify({ error: quota.message }), { status: quota.status });

  const userMessage = sanitizeUserText(parsed.data.message, 2000);

  const [{ data: profile }, { data: history }, { data: allTrades }] = await Promise.all([
    supabase.from("profiles").select("timezone, starting_balance").eq("id", user.id).single(),
    supabase.from("ai_messages").select("role, content").eq("user_id", user.id).order("created_at", { ascending: false }).limit(19),
    supabase.from("trades").select("*").eq("user_id", user.id).eq("status", "closed").order("closed_at", { ascending: false }).limit(300),
  ]);

  const trades = (allTrades ?? []) as unknown as Trade[];
  const metrics = computeDashboardMetrics(trades, {
    startingBalance: Number(profile?.starting_balance ?? 0),
    timezone: profile?.timezone ?? "UTC",
  });

  const forensics = computeTradingForensics(trades, {
    startingBalance: Number(profile?.starting_balance ?? 0),
    timezone: profile?.timezone ?? "UTC",
  });

  const contextBlock = JSON.stringify({
    forensics,
    kpis: {
      totalTrades: metrics.totalTrades,
      netPnl: metrics.netPnl,
      winRate: metrics.winRate,
      profitFactor: metrics.profitFactor,
      expectancy: metrics.expectancy,
      avgR: metrics.avgRealizedR,
      maxDrawdown: metrics.maxDrawdown,
    },
    last30Trades: trades.slice(0, 30).map((t) => ({
      date: (t.closed_at ?? t.opened_at).slice(0, 10),
      sym: t.symbol,
      mkt: t.market,
      side: t.side,
      pnl: t.pnl,
      r: t.r_multiple,
    })),
  });

  const contents = [
    ...[...(history ?? [])].reverse().map((m) => ({
      role: (m.role === "assistant" ? "model" : "user") as "user" | "model",
      parts: [{ text: m.content }],
    })),
    { role: "user" as const, parts: [{ text: userMessage }] },
  ];

  let upstreamStream: import("node:http").IncomingMessage;
  try {
    const opened = await openGeminiStream({
      model: getFastModel(),
      systemPrompt: `${COACH_SYSTEM_PROMPT}\n\n<journal_data>\n${contextBlock}\n</journal_data>`,
      contents,
      maxOutputTokens: 2500,
    });
    upstreamStream = opened.stream;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gemini streaming request failed.";
    return new Response(JSON.stringify({ error: message }), { status: 502 });
  }

  await Promise.all([
    supabase.from("ai_messages").insert({ user_id: user.id, role: "user", content: userMessage }),
    incrementAiQuota(user.id, "chat", quota.period, quota.usage),
  ]);

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const stream = new ReadableStream({
    async start(controller) {
      let fullReply = "";
      let buffer = "";
      try {
        for await (const chunk of upstreamStream) {
          buffer += decoder.decode(chunk as Buffer, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const rawJson = line.slice(5).trim();
            if (!rawJson) continue;
            try {
              const evt = JSON.parse(rawJson) as {
                candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
              };
              const delta = extractGeminiCandidateText(evt.candidates?.[0]?.content?.parts);
              if (delta) {
                fullReply += delta;
                controller.enqueue(encoder.encode(delta));
              }
            } catch {
              // Ignore partial SSE frames
            }
          }
        }
        if (fullReply.trim()) {
          await supabase.from("ai_messages").insert({
            user_id: user.id,
            role: "assistant",
            content: fullReply.trim(),
          });
        }
      } catch {
        controller.enqueue(encoder.encode("\n[Error generating coaching response. Please try again.]"));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
