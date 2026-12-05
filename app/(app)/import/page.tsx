import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { CsvImportWizard } from "@/components/trades/csv-import-wizard";
import type { PlanType } from "@/types/database";

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; account?: string }>;
}) {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: connections }, params] = await Promise.all([
    supabase.from("profiles").select("plan, base_currency").eq("id", user.id).single(),
    supabase
      .from("broker_connections")
      .select("id, label, platform")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    searchParams,
  ]);

  return (
    <CsvImportWizard
      plan={(profile?.plan === "pro" ? "pro" : "free") as PlanType}
      connections={connections ?? []}
      currency={profile?.base_currency ?? "USD"}
      initialMode={params.mode === "ai" ? "ai" : "csv"}
      defaultConnectionId={params.account ?? ""}
    />
  );
}
