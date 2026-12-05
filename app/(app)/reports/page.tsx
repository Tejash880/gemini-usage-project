import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { ReportsSuiteClient } from "@/components/reports/reports-suite-client";
import type { Tag, Trade, WeeklyReport } from "@/types/database";

export default async function ReportsPage() {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: tags }, { data: rawTrades }, { data: reports }, { data: connections }] = await Promise.all([
    supabase.from("profiles").select("starting_balance, base_currency, timezone").eq("id", user.id).single(),
    supabase.from("tags").select("*").eq("user_id", user.id),
    supabase.from("trades").select("*, trade_tags(tag_id)").eq("user_id", user.id).order("closed_at", { ascending: false }),
    supabase.from("weekly_reports").select("*").eq("user_id", user.id).order("week_start", { ascending: false }),
    supabase
      .from("broker_connections")
      .select("id, label, firm_name, account_login, platform")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  const tagMap = new Map<string, Tag>((tags ?? []).map((t) => [t.id, t as Tag]));
  const trades: Trade[] = (rawTrades ?? []).map((row) => ({
    ...(row as unknown as Trade),
    tags: ((row.trade_tags as { tag_id: string }[] | null) ?? []).map((l) => tagMap.get(l.tag_id)).filter((x): x is Tag => Boolean(x)),
  }));

  return (
    <ReportsSuiteClient
      trades={trades}
      reports={(reports ?? []) as WeeklyReport[]}
      tags={(tags ?? []) as Tag[]}
      connections={connections ?? []}
      startingBalance={Number(profile?.starting_balance ?? 0)}
      currency={profile?.base_currency ?? "USD"}
      timezone={profile?.timezone ?? "UTC"}
    />
  );
}
