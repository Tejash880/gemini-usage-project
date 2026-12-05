import { Resend } from "resend";
import { createAdminClient } from "@/lib/supabase/server";
import { COACH_SYSTEM_PROMPT, generateGeminiText, getReportsModel, logAiTokenUsage } from "@/lib/ai/gemini";
import { computeDashboardMetrics } from "@/lib/metrics";
import type { Trade } from "@/types/database";

export function getMondayUtcDateString(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

export async function generateWeeklyReportForUser(userId: string): Promise<{
  created: boolean;
  reason?: string;
  reportId?: string;
}> {
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("timezone, starting_balance, base_currency, weekly_report_email_enabled")
    .eq("id", userId)
    .single();

  if (!profile) return { created: false, reason: "no_profile" };

  const now = new Date();
  const weekStart = getMondayUtcDateString(now);
  const weekStartMs = new Date(`${weekStart}T00:00:00Z`).getTime();
  const prevWeekStartMs = weekStartMs - 7 * 86400_000;
  const thirtyDaysAgoMs = now.getTime() - 30 * 86400_000;

  const { data: rawTrades } = await admin
    .from("trades")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "closed")
    .gte("closed_at", new Date(thirtyDaysAgoMs).toISOString());

  const all30 = (rawTrades ?? []) as unknown as Trade[];
  const thisWeek = all30.filter((t) => new Date(t.closed_at ?? t.opened_at).getTime() >= weekStartMs);
  if (thisWeek.length === 0) return { created: false, reason: "no_trades_this_week" };

  const prevWeek = all30.filter((t) => {
    const ms = new Date(t.closed_at ?? t.opened_at).getTime();
    return ms >= prevWeekStartMs && ms < weekStartMs;
  });

  const opts = { startingBalance: Number(profile.starting_balance ?? 0), timezone: profile.timezone ?? "UTC" };
  const thisMetrics = computeDashboardMetrics(thisWeek, opts);
  const prevMetrics = computeDashboardMetrics(prevWeek, opts);
  const rollingMetrics = computeDashboardMetrics(all30, opts);

  const sortedByPnl = [...thisWeek].sort((a, b) => Number(b.pnl ?? 0) - Number(a.pnl ?? 0));
  const bestTrade = sortedByPnl[0];
  const worstTrade = sortedByPnl[sortedByPnl.length - 1];

  const payload = {
    weekStart,
    currency: profile.base_currency,
    thisWeek: {
      trades: thisMetrics.totalTrades,
      netPnl: thisMetrics.netPnl,
      winRate: thisMetrics.winRate,
      profitFactor: thisMetrics.profitFactor,
      avgR: thisMetrics.avgRealizedR,
    },
    previousWeek: { trades: prevMetrics.totalTrades, netPnl: prevMetrics.netPnl, winRate: prevMetrics.winRate },
    rolling30Day: { trades: rollingMetrics.totalTrades, netPnl: rollingMetrics.netPnl, winRate: rollingMetrics.winRate },
    bestTrade: bestTrade ? { symbol: bestTrade.symbol, side: bestTrade.side, pnl: bestTrade.pnl, r: bestTrade.r_multiple } : null,
    worstTrade: worstTrade ? { symbol: worstTrade.symbol, side: worstTrade.side, pnl: worstTrade.pnl, r: worstTrade.r_multiple } : null,
  };

  const res = await generateGeminiText({
    model: getReportsModel(),
    systemPrompt: COACH_SYSTEM_PROMPT,
    userPrompt: `Write a weekly trading performance report in Markdown with these exact H2 sections:
## Week at a glance
## Best and worst trade
## Patterns noticed
## Discipline score
## One focus for next week

<journal_data>
${JSON.stringify(payload)}
</journal_data>`,
    maxOutputTokens: 3000,
  });

  logAiTokenUsage("weekly-report", userId, res.inputTokens, res.outputTokens);
  const summaryMd = res.text || "Report unavailable.";

  const { data: saved } = await admin
    .from("weekly_reports")
    .upsert(
      { user_id: userId, week_start: weekStart, metrics: payload, summary_md: summaryMd },
      { onConflict: "user_id,week_start" }
    )
    .select("id")
    .single();

  if (process.env.RESEND_API_KEY && profile.weekly_report_email_enabled) {
    const { data: userRes } = await admin.auth.admin.getUserById(userId);
    const email = userRes.user?.email;
    if (email) {
      const resend = new Resend(process.env.RESEND_API_KEY);
      await resend.emails.send({
        from: "EdgeLog <onboarding@resend.dev>",
        to: email,
        subject: `EdgeLog Weekly Performance Report (${weekStart})`,
        text: `${summaryMd}\n\nManage email preferences in EdgeLog Settings.`,
      }).catch(() => undefined);
    }
  }

  return { created: true, reportId: saved?.id };
}
