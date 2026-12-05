import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ensureUserProfile } from "@/lib/supabase/profile";
import { decryptSecret, encryptSecret } from "@/lib/brokers/crypto";
import { getPlatformDefinition, type BrokerPlatform } from "@/lib/brokers/catalog";
import { decodeMtSecret, encodeMtSecret, provisionMetaApiAccount } from "@/lib/brokers/adapters";

const createSchema = z.object({
  label: z.string().trim().min(1).max(80),
  platform: z.enum([
    "mt5", "mt4", "ctrader", "tradelocker", "matchtrader", "dxtrade",
    "tradovate", "rithmic", "ibkr", "alpaca", "oanda",
    "binance", "bybit", "coinbase", "tradingview", "custom_webhook",
  ]),
  firmName: z.string().trim().min(1).max(80),
  accountLogin: z.string().trim().min(1).max(120),
  serverName: z.string().trim().max(120).optional().nullable(),
  secret: z.string().trim().max(500).optional().nullable(),
  metaApiToken: z.string().trim().max(10000).optional().nullable(),
});

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Decrypt only to compute a boolean flag; never send secret or token back to the client
  const { data, error } = await supabase
    .from("broker_connections")
    .select("id, label, platform, firm_name, account_login, server_name, auth_mode, webhook_token, status, last_synced_at, last_error, created_at, encrypted_secret")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const connections = (data ?? []).map((row) => {
    let hasCustomMetaApiToken = false;
    if (row.encrypted_secret && (row.platform === "mt4" || row.platform === "mt5")) {
      try {
        hasCustomMetaApiToken = Boolean(decodeMtSecret(decryptSecret(row.encrypted_secret)).metaApiToken);
      } catch {
        hasCustomMetaApiToken = false;
      }
    }
    const { encrypted_secret: _omitted, ...safeRow } = row;
    void _omitted;
    return { ...safeRow, hasCustomMetaApiToken };
  });
  return NextResponse.json({ connections });
}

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

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid connection details" }, { status: 400 });
  }

  const d = parsed.data;
  const def = getPlatformDefinition(d.platform as BrokerPlatform);
  const normalizedServer = d.serverName?.trim() || null;

  if (def.requiresServer && !normalizedServer) {
    return NextResponse.json({ error: `Server name is required for ${def.name}` }, { status: 400 });
  }

  if (def.supportsDirectSync && (!d.secret || d.secret.length === 0)) {
    return NextResponse.json({ error: `${def.secretLabel} is required for ${def.name} cloud sync.` }, { status: 400 });
  }

  await ensureUserProfile(supabase, user);

  // Prevent duplicate connections cleanly before calling MetaApi provisioning
  let existingQuery = supabase
    .from("broker_connections")
    .select("id")
    .eq("user_id", user.id)
    .eq("platform", d.platform)
    .eq("account_login", d.accountLogin);
  existingQuery = normalizedServer
    ? existingQuery.eq("server_name", normalizedServer)
    : existingQuery.is("server_name", null);
  const { data: existingConn } = await existingQuery.maybeSingle();

  if (existingConn) {
    return NextResponse.json(
      { error: "This account is already connected. Click Sync Now on the existing card or disconnect it first." },
      { status: 409 }
    );
  }

  const customToken = d.metaApiToken?.trim() || null;
  let encryptedSecret: string | null = null;
  if (d.secret && d.secret.length > 0) {
    const rawSecret =
      d.platform === "mt5" || d.platform === "mt4"
        ? encodeMtSecret(d.secret, customToken)
        : d.secret;
    encryptedSecret = encryptSecret(rawSecret);
  }

  let externalAccountId: string | null = null;
  if ((d.platform === "mt5" || d.platform === "mt4") && d.secret && normalizedServer) {
    try {
      externalAccountId = await provisionMetaApiAccount({
        name: `${d.firmName} #${d.accountLogin}`,
        login: d.accountLogin,
        investorPassword: d.secret,
        server: normalizedServer,
        platform: d.platform,
        metaApiToken: customToken,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not connect to MT4/MT5 server";
      return NextResponse.json({ error: msg }, { status: 400 });
    }
  }

  const { data, error } = await supabase
    .from("broker_connections")
    .insert({
      user_id: user.id,
      label: d.label,
      platform: d.platform,
      firm_name: d.firmName,
      account_login: d.accountLogin,
      server_name: normalizedServer,
      auth_mode: def.authMode,
      encrypted_secret: encryptedSecret,
      external_account_id: externalAccountId,
      status: externalAccountId ? "syncing" : "connected",
    })
    .select("id, label, platform, firm_name, account_login, server_name, auth_mode, webhook_token, status, last_synced_at, last_error, created_at")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json(
    {
      connection: { ...data, hasCustomMetaApiToken: Boolean(customToken) },
      provisioned: Boolean(externalAccountId),
    },
    { status: 201 }
  );
}
