import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { DashboardClient } from "@/components/charts/dashboard-client";
import type { PlanType, Tag, Trade } from "@/types/database";

export default async function DashboardPage() {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: tags }, { data: rawTrades }, { data: connections }] = await Promise.all([
    supabase
      .from("profiles")
      .select("onboarding_completed, base_currency, starting_balance, timezone, plan")
      .eq("id", user.id)
      .single(),
    supabase.from("tags").select("*").eq("user_id", user.id),
    supabase
      .from("trades")
      .select("*, trade_tags(tag_id)")
      .eq("user_id", user.id)
      .order("closed_at", { ascending: false }),
    supabase
      .from("broker_connections")
      .select("id, label, firm_name, account_login, platform")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  if (profile && !profile.onboarding_completed) redirect("/onboarding");

  const tagMap = new Map<string, Tag>((tags ?? []).map((t) => [t.id, t as Tag]));
  const trades: Trade[] = (rawTrades ?? []).map((row) => {
    const tagLinks = (row.trade_tags as { tag_id: string }[] | null) ?? [];
    return {
      ...(row as unknown as Trade),
      tags: tagLinks.map((l) => tagMap.get(l.tag_id)).filter((x): x is Tag => Boolean(x)),
    };
  });

  return (
    <DashboardClient
      trades={trades}
      tags={(tags ?? []) as Tag[]}
      connections={connections ?? []}
      startingBalance={Number(profile?.starting_balance ?? 0)}
      currency={profile?.base_currency ?? "USD"}
      timezone={profile?.timezone ?? "UTC"}
      plan={(profile?.plan === "pro" ? "pro" : "free") as PlanType}
    />
  );
}
