import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { PlaybooksClient } from "@/components/playbooks/playbooks-client";
import type { NotebookNote } from "@/components/notebook/notebook-client";
import type { Tag, Trade } from "@/types/database";

export default async function PlaybooksPage() {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: tags }, { data: trades }, { data: playbookNotes }] = await Promise.all([
    supabase.from("profiles").select("base_currency, starting_balance, timezone").eq("id", user.id).single(),
    supabase.from("tags").select("*").eq("user_id", user.id).order("name"),
    supabase
      .from("trades")
      .select("*, trade_tags(tag:tags(*))")
      .eq("user_id", user.id)
      .order("opened_at", { ascending: false }),
    supabase
      .from("notebook_notes")
      .select("*")
      .eq("user_id", user.id)
      .eq("folder", "Playbooks")
      .eq("is_trashed", false),
  ]);

  const normalizedTrades = (trades ?? []).map((t) => ({
    ...t,
    tags: Array.isArray(t.trade_tags)
      ? t.trade_tags.map((j: { tag: Tag }) => j.tag).filter(Boolean)
      : [],
  })) as Trade[];

  return (
    <PlaybooksClient
      userId={user.id}
      initialTags={(tags ?? []) as Tag[]}
      trades={normalizedTrades}
      initialPlaybookNotes={(playbookNotes ?? []) as NotebookNote[]}
      startingBalance={Number(profile?.starting_balance ?? 0)}
      currency={profile?.base_currency ?? "USD"}
      timezone={profile?.timezone ?? "UTC"}
    />
  );
}
