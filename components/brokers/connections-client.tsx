"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock, Copy, Download, KeyRound, Link2, Plus, RefreshCw, ShieldCheck, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  getPlatformDefinition,
  PLATFORM_CATALOG,
  POPULAR_FIRMS,
  type BrokerPlatform,
} from "@/lib/brokers/catalog";
import { formatDateTimeDisplay } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

export interface PublicConnection {
  id: string;
  label: string;
  platform: BrokerPlatform;
  firm_name: string;
  account_login: string;
  server_name: string | null;
  auth_mode: string;
  webhook_token: string;
  status: string;
  last_synced_at: string | null;
  last_error: string | null;
  hasCustomMetaApiToken?: boolean;
}

export function ConnectionsClient({
  initialConnections,
  timezone = "UTC",
}: {
  initialConnections: PublicConnection[];
  timezone?: string;
}) {
  const router = useRouter();
  const [connections, setConnections] = useState<PublicConnection[]>(initialConnections);
  const [platform, setPlatform] = useState<BrokerPlatform>("mt5");
  const [firmName, setFirmName] = useState("FundingPips");
  const [label, setLabel] = useState("");
  const [accountLogin, setAccountLogin] = useState("");
  const [serverName, setServerName] = useState("");
  const [serverSuggestions, setServerSuggestions] = useState<string[]>([]);
  const [secret, setSecret] = useState("");
  const [metaApiToken, setMetaApiToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setConnections(initialConnections);
  }, [initialConnections]);

  const def = getPlatformDefinition(platform);
  const isMetaTrader = platform === "mt5" || platform === "mt4";

  function handlePlatformChange(nextPlatform: BrokerPlatform) {
    setPlatform(nextPlatform);
    setAccountLogin("");
    setServerName("");
    setSecret("");
    setMetaApiToken("");
    setServerSuggestions([]);
  }

  // Fetch matching MetaApi known server names while user edits broker/server on MT4/MT5
  useEffect(() => {
    if (!isMetaTrader) {
      setServerSuggestions([]);
      return;
    }
    const query = (serverName.trim() || firmName.trim()).slice(0, 40);
    if (query.length < 2) {
      setServerSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const headers: Record<string, string> = {};
        if (metaApiToken.trim()) {
          headers["x-metaapi-token"] = metaApiToken.trim();
        }
        const res = await fetch(
          `/api/brokers/mt-servers?platform=${platform}&q=${encodeURIComponent(query)}`,
          { signal: controller.signal, headers }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { servers?: string[] };
        if (Array.isArray(data.servers)) {
          setServerSuggestions(data.servers);
        }
      } catch {
        // Ignore aborted or offline autocomplete requests
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [platform, isMetaTrader, serverName, firmName, metaApiToken]);

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/brokers/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: label.trim() || `${firmName} ${def.name} #${accountLogin}`,
          platform,
          firmName: firmName.trim(),
          accountLogin: accountLogin.trim(),
          serverName: def.requiresServer ? serverName.trim() || null : null,
          secret: secret.trim() || null,
          metaApiToken: isMetaTrader ? metaApiToken.trim() || null : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to connect account.");
        return;
      }
      setConnections((prev) => [data.connection, ...prev]);
      setLabel("");
      setAccountLogin("");
      setServerName("");
      setSecret("");
      setMetaApiToken("");
      if (data.provisioned && data.connection?.id) {
        toast.success("MetaTrader account connected! Starting cloud terminal and auto-syncing trades...");
        router.refresh();
        void handleSync(data.connection.id, { maxAttempts: 12 });
        return;
      }
      toast.success("Account connected and credentials encrypted.");
      router.refresh();
    } catch {
      toast.error("Network error while connecting.");
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  }

  // Resume auto-syncing any pending cloud terminal if user revisits /connections or initial warmup takes >2m
  useEffect(() => {
    if (syncingId) return;
    const pendingConn = connections.find(
      (c) => c.status === "syncing" && getPlatformDefinition(c.platform).supportsDirectSync
    );
    if (!pendingConn) return;

    const timer = setTimeout(() => {
      if (mountedRef.current) {
        void handleSync(pendingConn.id, { maxAttempts: 4 });
      }
    }, 12_000);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connections, syncingId]);

  async function handleSync(id: string, opts?: { maxAttempts?: number }) {
    const maxAttempts = opts?.maxAttempts ?? 6;
    setSyncingId(id);
    try {
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (!mountedRef.current) return;

        const res = await fetch("/api/brokers/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ connectionId: id }),
        });
        const data = await res.json();

        if (res.status === 202 || data.pending) {
          if (!mountedRef.current) return;
          setConnections((prev) =>
            prev.map((c) => (c.id === id ? { ...c, status: "syncing", last_error: null } : c))
          );
          if (attempt < maxAttempts) {
            if (attempt === 1) {
              toast.info("Cloud terminal is connecting to your broker. Auto-syncing once ready...");
            }
            await new Promise((resolve) => setTimeout(resolve, 10_000));
            continue;
          }
          toast.info(data.message ?? "Terminal still connecting. Click Sync Now in ~20 seconds.");
          router.refresh();
          return;
        }

        if (!res.ok) {
          if (!mountedRef.current) return;
          setConnections((prev) =>
            prev.map((c) => (c.id === id ? { ...c, status: "error", last_error: data.error ?? "Sync failed." } : c))
          );
          toast.error(data.error ?? "Sync failed.");
          router.refresh();
          return;
        }

        if (!mountedRef.current) return;
        setConnections((prev) =>
          prev.map((c) =>
            c.id === id
              ? { ...c, status: "connected", last_synced_at: data.lastSyncedAt ?? new Date().toISOString(), last_error: null }
              : c
          )
        );
        const openNote = typeof data.openPositions === "number" && data.openPositions > 0
          ? `, ${data.openPositions} open position(s) live`
          : "";
        const balanceNote = typeof data.appliedStartingBalance === "number" && data.appliedStartingBalance > 0
          ? ` Starting balance auto-set to $${data.appliedStartingBalance.toLocaleString()}.`
          : "";
        toast.success(
          `Synced: ${data.imported} new trade(s), ${data.skippedDuplicates} duplicate(s) skipped${openNote}.${balanceNote}`
        );
        router.refresh();
        return;
      }
    } catch {
      if (mountedRef.current) {
        toast.error("Network error during sync.");
      }
    } finally {
      if (mountedRef.current) {
        setSyncingId(null);
      }
    }
  }

  async function handleDisconnect(id: string) {
    const res = await fetch(`/api/brokers/connections/${id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("Could not disconnect account.");
      return;
    }
    setConnections((prev) => prev.filter((c) => c.id !== id));
    toast.success("Account disconnected.");
    router.refresh();
  }

  function copyWebhookInfo(token: string) {
    const url = `${window.location.origin}/api/brokers/webhook`;
    navigator.clipboard.writeText(`URL: ${url}\nHeader: x-edgelog-token: ${token}`);
    toast.success("Webhook URL and token copied.");
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Brokers, Prop Firms &amp; Platforms</h1>
        <p className="text-sm text-text-secondary">
          Cloud Auto-Sync supports MetaTrader 4/5, Binance Futures, Bybit, OANDA, and Alpaca. Stream any other broker via Webhook Bridge or CSV import.
        </p>
      </div>

      {/* Add Connection Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Link2 className="h-5 w-5 text-accent" />
            Connect an Account
          </CardTitle>
          <CardDescription className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-profit" />
            Credentials are encrypted with AES-256-GCM at rest. Always prefer Investor (Read-Only) passwords or Read-Only API keys.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleConnect} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="platform">Platform</Label>
                <Select
                  id="platform"
                  value={platform}
                  onChange={(e) => handlePlatformChange(e.target.value as BrokerPlatform)}
                >
                  {PLATFORM_CATALOG.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.supportsDirectSync ? "Auto-Sync" : "Webhook"})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="firmName">Broker / Prop Firm</Label>
                <Input
                  id="firmName"
                  list="firm-suggestions"
                  placeholder="FundingPips, FTMO, IC Markets, Binance..."
                  value={firmName}
                  onChange={(e) => setFirmName(e.target.value)}
                  required
                />
                <datalist id="firm-suggestions">
                  {POPULAR_FIRMS.map((f) => <option key={f} value={f} />)}
                </datalist>
              </div>
            </div>

            {/* Quick Firm Chips */}
            <div className="flex flex-wrap gap-1.5">
              {POPULAR_FIRMS.slice(0, 8).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFirmName(f)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs transition-colors",
                    firmName === f
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-border bg-bg text-text-secondary hover:text-text-primary"
                  )}
                >
                  {f}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="accountLogin">{def.accountLabel}</Label>
                <Input
                  id="accountLogin"
                  placeholder={isMetaTrader ? "e.g., 20528635" : "Account / Key ID"}
                  className="font-mono"
                  value={accountLogin}
                  onChange={(e) => setAccountLogin(e.target.value)}
                  required
                />
              </div>

              {def.requiresServer && (
                <div className="space-y-1.5">
                  <Label htmlFor="serverName">Server</Label>
                  <Input
                    id="serverName"
                    list={isMetaTrader ? "mt-server-suggestions" : undefined}
                    placeholder={def.serverPlaceholder ?? "Server name"}
                    className="font-mono"
                    value={serverName}
                    onChange={(e) => setServerName(e.target.value)}
                    required
                  />
                  {isMetaTrader && (
                    <datalist id="mt-server-suggestions">
                      {serverSuggestions.map((s) => <option key={s} value={s} />)}
                    </datalist>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="secret">{def.secretLabel}</Label>
                <Input
                  id="secret"
                  type="password"
                  autoComplete="new-password"
                  placeholder={def.supportsDirectSync ? "Required read-only password or API key" : "Optional secret"}
                  className="font-mono"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  required={def.supportsDirectSync}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="label">Account Nickname (Optional)</Label>
                <Input
                  id="label"
                  placeholder="e.g., 50K Challenge Phase 1"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </div>
            </div>

            {isMetaTrader && (
              <div className="rounded-lg border border-border bg-elevated/40 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="metaApiToken" className="flex items-center gap-1.5 text-xs font-semibold">
                    <KeyRound className="h-3.5 w-3.5 text-accent" />
                    Personal MetaApi API Token (Optional)
                  </Label>
                  <span className="text-[11px] text-text-secondary">
                    Needed when linking extra MT4/MT5 accounts or bypassing shared quota
                  </span>
                </div>
                <Input
                  id="metaApiToken"
                  type="password"
                  autoComplete="off"
                  placeholder="Paste your MetaApi JWT token from app.metaapi.cloud (leave blank to use default server token)"
                  className="font-mono text-xs"
                  value={metaApiToken}
                  onChange={(e) => setMetaApiToken(e.target.value)}
                />
                <p className="text-[11px] text-text-secondary">
                  Create a free token at <span className="font-mono text-text-primary">app.metaapi.cloud</span> → API Access → Generate Token. Stored AES-256-GCM encrypted with your account login, or download the free MT5 Auto-Sync EA after adding an account.
                </p>
              </div>
            )}

            {isMetaTrader && serverSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-text-secondary">Matching servers:</span>
                {serverSuggestions.slice(0, 5).map((srv) => (
                  <button
                    key={srv}
                    type="button"
                    onClick={() => setServerName(srv)}
                    className="rounded border border-border bg-elevated px-2 py-0.5 font-mono text-[11px] text-accent hover:border-accent"
                  >
                    {srv}
                  </button>
                ))}
              </div>
            )}

            <p className="text-xs text-text-secondary">{def.helperText}</p>

            <Button type="submit" disabled={submitting}>
              <Plus className="h-4 w-4" />
              {submitting ? "Connecting to broker (may take ~60s)..." : `Connect ${def.name} Account`}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Connected Accounts List */}
      <div className="space-y-3">
        <h2 className="text-base font-semibold">Connected Accounts ({connections.length})</h2>
        {connections.length === 0 ? (
          <Card className="p-8 text-center text-sm text-text-secondary">
            No broker or prop firm accounts connected yet. Add one above to auto-sync your trades.
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {connections.map((c) => {
              const pDef = getPlatformDefinition(c.platform);
              return (
                <Card key={c.id} className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{c.label}</span>
                        <span className="rounded bg-elevated px-2 py-0.5 font-mono text-[10px] uppercase text-accent">
                          {c.platform}
                        </span>
                        {(c.platform === "mt4" || c.platform === "mt5") && (
                          <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-text-secondary">
                            {c.hasCustomMetaApiToken ? "Personal MetaApi Key" : "Server Key"}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 font-mono text-xs text-text-secondary">
                        {c.firm_name} · #{c.account_login}
                        {c.server_name ? ` · ${c.server_name}` : ""}
                      </div>
                    </div>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium capitalize",
                        c.status === "connected"
                          ? "bg-profit/15 text-profit"
                          : c.status === "error"
                            ? "bg-loss/15 text-loss"
                            : "bg-warning/15 text-warning"
                      )}
                    >
                      {c.status === "syncing" ? (
                        <Clock className="h-3 w-3" />
                      ) : (
                        <CheckCircle2 className="h-3 w-3" />
                      )}
                      {c.status}
                    </span>
                  </div>

                  {c.status === "syncing" && !c.last_error && (
                    <p className="rounded bg-warning/10 px-2.5 py-1.5 text-xs text-warning">
                      Cloud terminal is connecting to your broker (typically 30s–3m). Trades will auto-sync as soon as it connects.
                    </p>
                  )}

                  {c.last_error && (
                    <p className="rounded bg-loss/10 px-2.5 py-1.5 text-xs text-loss">{c.last_error}</p>
                  )}

                  <div className="text-xs text-text-secondary">
                    Last synced: {c.last_synced_at ? formatDateTimeDisplay(c.last_synced_at, timezone) : "Never"}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {pDef.supportsDirectSync ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={syncingId === c.id}
                        onClick={() => handleSync(c.id)}
                      >
                        <RefreshCw className={cn("h-3.5 w-3.5", syncingId === c.id && "animate-spin")} />
                        {syncingId === c.id ? "Syncing..." : "Sync Now"}
                      </Button>
                    ) : (
                      <Button asChild size="sm" variant="secondary">
                        <Link href="/import">
                          <Upload className="h-3.5 w-3.5" />
                          Import CSV
                        </Link>
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => copyWebhookInfo(c.webhook_token)}>
                      <Copy className="h-3.5 w-3.5" />
                      Copy EA / Webhook Token
                    </Button>
                    {(c.platform === "mt5" || c.platform === "mt4") && (
                      <>
                        <Button asChild size="sm" variant="ghost">
                          <a href={`/api/brokers/ea?connectionId=${c.id}`} download>
                            <Download className="h-3.5 w-3.5" />
                            Download MT5 EA (.mq5)
                          </a>
                        </Button>
                        <Button asChild size="sm" variant="ghost">
                          <Link href={`/import?mode=ai&account=${c.id}`}>
                            Record via AI
                          </Link>
                        </Button>
                      </>
                    )}
                    <Button size="sm" variant="danger" onClick={() => handleDisconnect(c.id)} aria-label="Disconnect account">
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
