import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/brokers/crypto";
import {
  decodeMtSecret,
  fetchAdapterSyncBundle,
  provisionMetaApiAccount,
  SyncPendingError,
  type BrokerConnectionRecord,
} from "@/lib/brokers/adapters";

const syncSchema = z.object({ connectionId: z.string().uuid() });

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = syncSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid connectionId" }, { status: 400 });

  const { data: conn } = await supabase
    .from("broker_connections")
    .select("*")
    .eq("id", parsed.data.connectionId)
    .eq("user_id", user.id)
    .single();

  if (!conn) return NextResponse.json({ error: "Connection not found" }, { status: 404 });

  await supabase.from("broker_connections").update({ status: "syncing", last_error: null }).eq("id", conn.id);

  try {
    const secret = conn.encrypted_secret ? decryptSecret(conn.encrypted_secret) : null;
    const decodedMt = conn.platform === "mt5" || conn.platform === "mt4" ? decodeMtSecret(secret) : null;
    let resolvedExternalId = conn.external_account_id;
    if ((conn.platform === "mt5" || conn.platform === "mt4") && !resolvedExternalId && decodedMt?.investorPassword && conn.server_name) {
      resolvedExternalId = await provisionMetaApiAccount({
        name: `${conn.firm_name} #${conn.account_login}`,
        login: conn.account_login,
        investorPassword: decodedMt.investorPassword,
        server: conn.server_name,
        platform: conn.platform,
        metaApiToken: decodedMt.metaApiToken,
      });
      await supabase
        .from("broker_connections")
        .update({ external_account_id: resolvedExternalId })
        .eq("id", conn.id);
    }

    const bundle = await fetchAdapterSyncBundle(
      { ...(conn as unknown as BrokerConnectionRecord), external_account_id: resolvedExternalId },
      secret
    );
    const syncedTrades = bundle.trades;

    let imported = 0;
    let skippedDuplicates = 0;

    // Reconcile open MT4/MT5 positions: remove open-* rows that have now closed or disappeared
    if (conn.platform === "mt5" || conn.platform === "mt4") {
      const openPrefix = `${conn.platform}:${conn.id.slice(0, 8)}:open-`;
      const activeOpenExternalIds = new Set(
        bundle.openPositionIds.map((posId) => `${openPrefix}${posId}`)
      );
      const { data: currentOpenRows } = await supabase
        .from("trades")
        .select("id, external_id")
        .eq("user_id", user.id)
        .eq("connection_id", conn.id)
        .eq("status", "open")
        .like("external_id", `${openPrefix}%`);

      const staleIds = (currentOpenRows ?? [])
        .filter((r) => !r.external_id || !activeOpenExternalIds.has(r.external_id))
        .map((r) => r.id);
      if (staleIds.length > 0) {
        await supabase.from("trades").delete().in("id", staleIds).eq("user_id", user.id);
      }
    }

    if (syncedTrades.length > 0) {
      const incomingExtIds = Array.from(
        new Set(syncedTrades.map((t) => t.external_id).filter((v): v is string => Boolean(v)))
      );
      const existingSet = new Set<string>();
      for (let i = 0; i < incomingExtIds.length; i += 500) {
        const idChunk = incomingExtIds.slice(i, i + 500);
        const { data: existing } = await supabase
          .from("trades")
          .select("external_id")
          .eq("user_id", user.id)
          .in("external_id", idChunk);
        for (const r of existing ?? []) {
          if (r.external_id) existingSet.add(r.external_id);
        }
      }
      const newClosedRows = syncedTrades
        .filter((t) => t.status === "closed" && !existingSet.has(t.external_id))
        .map((t) => ({ ...t, user_id: user.id, connection_id: conn.id }));
      const openRows = syncedTrades
        .filter((t) => t.status === "open")
        .map((t) => ({ ...t, user_id: user.id, connection_id: conn.id }));

      skippedDuplicates = syncedTrades.filter((t) => t.status === "closed").length - newClosedRows.length;

      for (let i = 0; i < newClosedRows.length; i += 200) {
        const batch = newClosedRows.slice(i, i + 200);
        const { error: upErr } = await supabase
          .from("trades")
          .upsert(batch, { onConflict: "user_id,external_id", ignoreDuplicates: true });
        if (upErr) throw new Error(upErr.message);
      }

      if (openRows.length > 0) {
        const { error: openErr } = await supabase
          .from("trades")
          .upsert(openRows, { onConflict: "user_id,external_id", ignoreDuplicates: false });
        if (openErr) throw new Error(openErr.message);
      }
      imported = newClosedRows.length + openRows.filter((r) => !existingSet.has(r.external_id)).length;
    }

    // Auto-fill starting_balance from broker deposit deal when profile starting_balance is 0
    let appliedStartingBalance: number | null = null;
    if (bundle.detectedStartingBalance && bundle.detectedStartingBalance > 0) {
      const { data: prof } = await supabase
        .from("profiles")
        .select("starting_balance")
        .eq("id", user.id)
        .maybeSingle();
      if (prof && (prof.starting_balance === null || Number(prof.starting_balance) === 0)) {
        await supabase
          .from("profiles")
          .update({ starting_balance: bundle.detectedStartingBalance })
          .eq("id", user.id);
        appliedStartingBalance = bundle.detectedStartingBalance;
      }
    }

    const syncedAt = new Date().toISOString();
    await supabase
      .from("broker_connections")
      .update({ status: "connected", last_synced_at: syncedAt, last_error: null })
      .eq("id", conn.id);

    return NextResponse.json({
      ok: true,
      imported,
      skippedDuplicates,
      openPositions: bundle.openPositionIds.length,
      appliedStartingBalance,
      lastSyncedAt: syncedAt,
    });
  } catch (err) {
    if (err instanceof SyncPendingError) {
      await supabase
        .from("broker_connections")
        .update({ status: "syncing", last_error: null })
        .eq("id", conn.id);
      return NextResponse.json({ ok: false, pending: true, message: err.message }, { status: 202 });
    }

    const msg = err instanceof Error ? err.message : "Sync failed";
    await supabase
      .from("broker_connections")
      .update({ status: "error", last_error: msg.slice(0, 300) })
      .eq("id", conn.id);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
