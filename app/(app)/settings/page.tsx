import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { getCurrentPeriod, getMonthStartIso } from "@/lib/plans/limits";
import { SettingsClient } from "@/components/layout/settings-client";
import type { AiUsage, Profile, Tag } from "@/types/database";

export default async function SettingsPage() {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: tags }, { data: usage }, { count: tradesThisMonth }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("tags").select("*").eq("user_id", user.id).order("kind").order("name"),
    supabase.from("ai_usage").select("*").eq("user_id", user.id).eq("period", getCurrentPeriod()).maybeSingle(),
    supabase.from("trades").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", getMonthStartIso()),
  ]);

  if (!profile) redirect("/onboarding");

  return (
    <SettingsClient
      profile={profile as unknown as Profile}
      tags={(tags ?? []) as Tag[]}
      usage={(usage as AiUsage | null) ?? null}
      tradesThisMonth={tradesThisMonth ?? 0}
    />
  );
}
