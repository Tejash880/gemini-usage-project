import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { AssistantClient } from "@/components/ai/assistant-client";
import type { AiMessage } from "@/types/database";

export default async function AssistantPage() {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const [{ data: messages }, { data: profile }, { data: connections }] = await Promise.all([
    supabase
      .from("ai_messages")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(50),
    supabase.from("profiles").select("base_currency").eq("id", user.id).maybeSingle(),
    supabase
      .from("broker_connections")
      .select("id, label, platform")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  return (
    <AssistantClient
      initialMessages={(messages ?? []) as AiMessage[]}
      connections={connections ?? []}
      currency={profile?.base_currency ?? "USD"}
    />
  );
}
