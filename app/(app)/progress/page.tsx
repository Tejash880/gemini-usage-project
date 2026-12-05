import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { getZonedParts } from "@/lib/metrics";
import { evaluateTradingRule, formatRuleConditionDisplay } from "@/lib/metrics/rules";
import { normalizeTimeZone } from "@/lib/utils/format";
import { ProgressTrackerClient } from "@/components/progress/progress-tracker-client";

const DEFAULT_RULES = [
  { name: "Start my day by 09:30", rule_type: "start_day_by", condition_value: "09:30" },
  { name: "Link trades to playbook", rule_type: "link_playbook", condition_value: "100%" },
  { name: "Input Stop loss to all trades", rule_type: "require_stop_loss", condition_value: "100%" },
  { name: "Net max loss / trade", rule_type: "max_loss_trade", condition_value: "$100" },
  { name: "Net max loss / day", rule_type: "max_loss_day", condition_value: "$100" },
] as const;

export default async function ProgressPage() {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const thirtySixDaysAgo = new Date(Date.now() - 36 * 86400_000).toISOString().slice(0, 10);
  const twoDaysAgoIso = new Date(Date.now() - 2 * 86400_000).toISOString();

  const [{ data: profile }, { data: initialRulesRows }, { data: todayTrades }, { data: checkins }] = await Promise.all([
    supabase.from("profiles").select("timezone").eq("id", user.id).single(),
    supabase
      .from("trading_rules")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .order("created_at", { ascending: true }),
    supabase
      .from("trades")
      .select("pnl, stop_loss, opened_at, trade_tags(tag_id)")
      .eq("user_id", user.id)
      .gte("opened_at", twoDaysAgoIso),
    supabase
      .from("rule_checkins")
      .select("*")
      .eq("user_id", user.id)
      .gte("checkin_date", thirtySixDaysAgo)
      .order("checkin_date", { ascending: true }),
  ]);

  const timeZone = normalizeTimeZone(profile?.timezone);
  const todayKey = getZonedParts(new Date().toISOString(), timeZone).dateKey;

  let rulesRows = initialRulesRows;
  if (!rulesRows || rulesRows.length === 0) {
    const { data: inserted } = await supabase
      .from("trading_rules")
      .insert(DEFAULT_RULES.map((r) => ({ ...r, user_id: user.id })))
      .select("*");
    rulesRows = inserted ?? [];
  }

  const list = (todayTrades ?? []).filter(
    (t) => getZonedParts(t.opened_at, timeZone).dateKey === todayKey
  );
  const slCount = list.filter((t) => t.stop_loss !== null).length;
  const pbCount = list.filter((t) => Array.isArray(t.trade_tags) && t.trade_tags.length > 0).length;
  const netPnl = list.reduce((s, t) => s + Number(t.pnl ?? 0), 0);
  const worstTrade = list.reduce((m, t) => Math.min(m, Number(t.pnl ?? 0)), 0);

  const checkinList = checkins ?? [];
  const todayCheckin = checkinList.find((c) => c.checkin_date === todayKey);
  const completedSet = new Set<string>(todayCheckin?.completed_rule_ids ?? []);

  // Build 35-day heatmap cells oldest -> today
  const checkinScoreMap = new Map<string, number>(
    checkinList.map((c) => [c.checkin_date, Number(c.score_pct ?? 0)])
  );
  const baseMs = new Date(`${todayKey}T12:00:00Z`).getTime();
  const gridDays = Array.from({ length: 35 }).map((_, idx) => {
    const offset = 34 - idx;
    const dateKey = new Date(baseMs - offset * 86400_000).toISOString().slice(0, 10);
    return { date: dateKey, scorePct: checkinScoreMap.get(dateKey) ?? 0 };
  });

  // Compute real streaks & follow rates across recorded days
  const reversedCheckins = [...checkinList].reverse();
  const totalCheckins = checkinList.length;

  const initialRules = rulesRows.map((rule) => {
    const autoPass = evaluateTradingRule({
      ruleType: rule.rule_type,
      name: rule.name,
      conditionValue: rule.condition_value,
      todayTradesCount: list.length,
      slCount,
      playbookCount: pbCount,
      worstTradePnl: worstTrade,
      netDayPnl: netPnl,
    });

    const completedToday = completedSet.has(rule.id) || autoPass;

    let streak = 0;
    for (const c of reversedCheckins) {
      if ((c.completed_rule_ids ?? []).includes(rule.id)) streak += 1;
      else if (c.checkin_date !== todayKey) break;
    }
    if (completedToday && !completedSet.has(rule.id)) streak += 1;

    const followedDays = checkinList.filter((c) => (c.completed_rule_ids ?? []).includes(rule.id)).length;
    const followRatePct =
      totalCheckins > 0
        ? Math.round((followedDays / totalCheckins) * 100)
        : completedToday
          ? 100
          : 0;

    return {
      id: rule.id,
      name: rule.name,
      condition: formatRuleConditionDisplay(rule.rule_type, rule.condition_value),
      completedToday,
      streak,
      followRatePct,
    };
  });

  const todayDisplay = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
  }).format(new Date(`${todayKey}T12:00:00Z`));

  return (
    <ProgressTrackerClient
      userId={user.id}
      todayDateKey={todayKey}
      todayDisplay={todayDisplay}
      initialDayStarted={Boolean(todayCheckin?.started_at)}
      initialRules={initialRules}
      gridDays={gridDays}
      todayTradeCount={list.length}
      todaySlRate={list.length > 0 ? Math.round((slCount / list.length) * 100) : 0}
      todayPlaybookRate={list.length > 0 ? Math.round((pbCount / list.length) * 100) : 0}
      todayNetPnl={netPnl}
    />
  );
}
