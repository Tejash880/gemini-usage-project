import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/brokers/crypto";
import { decodeMtSecret } from "@/lib/brokers/adapters";
import { ConnectionsClient, type PublicConnection } from "@/components/brokers/connections-client";

export default async function ConnectionsPage() {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const [{ data }, { data: profile }] = await Promise.all([
    supabase
      .from("broker_connections")
      .select("id, label, platform, firm_name, account_login, server_name, auth_mode, webhook_token, status, last_synced_at, last_error, encrypted_secret")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase.from("profiles").select("timezone").eq("id", user.id).single(),
  ]);

  const initialConnections: PublicConnection[] = (data ?? []).map((row) => {
    let hasCustomMetaApiToken = false;
    if (row.encrypted_secret && (row.platform === "mt4" || row.platform === "mt5")) {
      try {
        hasCustomMetaApiToken = Boolean(decodeMtSecret(decryptSecret(row.encrypted_secret)).metaApiToken);
      } catch {
        hasCustomMetaApiToken = false;
      }
    }
    const { encrypted_secret: _omitted, ...safe } = row;
    void _omitted;
    return { ...(safe as unknown as PublicConnection), hasCustomMetaApiToken };
  });

  return (
    <ConnectionsClient
      initialConnections={initialConnections}
      timezone={profile?.timezone ?? "UTC"}
    />
  );
}
