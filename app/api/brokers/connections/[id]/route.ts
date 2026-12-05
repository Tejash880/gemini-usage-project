import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/brokers/crypto";
import { decodeMtSecret, deleteMetaApiAccount } from "@/lib/brokers/adapters";

export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid connection id" }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: existing } = await supabase
    .from("broker_connections")
    .select("id, external_account_id, encrypted_secret")
    .eq("id", id)
    .eq("user_id", user.id)
    .single();

  if (!existing) return NextResponse.json({ error: "Connection not found" }, { status: 404 });

  let metaApiToken: string | null = null;
  if (existing.encrypted_secret) {
    try {
      metaApiToken = decodeMtSecret(decryptSecret(existing.encrypted_secret)).metaApiToken;
    } catch {
      metaApiToken = null;
    }
  }

  const { error } = await supabase
    .from("broker_connections")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  if (existing.external_account_id) {
    await deleteMetaApiAccount(existing.external_account_id, metaApiToken);
  }

  return NextResponse.json({ ok: true });
}
