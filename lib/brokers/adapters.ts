import crypto from "node:crypto";
import type { MarketType, TradeSide } from "@/types/database";
import { getPlatformDefinition, type BrokerPlatform } from "@/lib/brokers/catalog";
import { calculateMultiAssetGrossPnl } from "@/lib/metrics/instruments";
import { calculateNetPnl, calculateRiskPerTrade, calculateRMultiple } from "@/lib/metrics/trade-math";
import { httpRequest } from "@/lib/utils/http";

const METAAPI_PROV_BASE = "https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai";

let cachedClientDomain: { domain: string; fetchedAt: number } | null = null;

export class SyncPendingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncPendingError";
  }
}

export interface BrokerConnectionRecord {
  id: string;
  user_id: string;
  label: string;
  platform: BrokerPlatform;
  firm_name: string;
  account_login: string;
  server_name: string | null;
  auth_mode: string;
  encrypted_secret: string | null;
  external_account_id: string | null;
  webhook_token: string;
  status: string;
  last_synced_at: string | null;
  last_error: string | null;
}

export interface NormalizedSyncedTrade {
  market: MarketType;
  symbol: string;
  side: TradeSide;
  status: "open" | "closed";
  quantity: number;
  entry_price: number;
  exit_price: number | null;
  stop_loss: number | null;
  take_profit: number | null;
  fees: number;
  pnl: number | null;
  r_multiple: number | null;
  opened_at: string;
  closed_at: string | null;
  external_id: string;
  source: string;
}

export interface MetaApiDeal {
  id: string;
  positionId?: string;
  symbol?: string;
  type?: string;
  entryType?: string;
  volume?: number;
  price?: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  commission?: number;
  swap?: number;
  profit?: number;
  time?: string;
}

export interface MetaApiPosition {
  id: string;
  symbol?: string;
  type?: string;
  volume?: number;
  openPrice?: number;
  currentPrice?: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  commission?: number;
  swap?: number;
  profit?: number;
  unrealizedProfit?: number;
  realizedProfit?: number;
  time?: string;
}

export interface AdapterSyncBundle {
  trades: NormalizedSyncedTrade[];
  detectedStartingBalance: number | null;
  openPositionIds: string[];
  closedPositionIds: string[];
}

export interface DecodedMtSecret {
  investorPassword: string;
  metaApiToken: string | null;
}

export function encodeMtSecret(investorPassword: string, metaApiToken?: string | null): string {
  const token = metaApiToken?.trim() || "";
  if (!token) return investorPassword;
  return JSON.stringify({ v: 1, investorPassword, metaApiToken: token });
}

export function decodeMtSecret(decryptedSecret: string | null | undefined): DecodedMtSecret {
  const raw = decryptedSecret ?? "";
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as { v?: number; investorPassword?: string; metaApiToken?: string | null };
      if (parsed && typeof parsed.investorPassword === "string") {
        return {
          investorPassword: parsed.investorPassword,
          metaApiToken: typeof parsed.metaApiToken === "string" && parsed.metaApiToken.trim() ? parsed.metaApiToken.trim() : null,
        };
      }
    } catch {
      // Plain password happened to start with "{"
    }
  }
  return { investorPassword: raw, metaApiToken: null };
}

export function resolveMetaApiToken(tokenOverride?: string | null): string | null {
  const clean = tokenOverride?.trim();
  if (clean) return clean;
  return process.env.METAAPI_TOKEN?.trim() || null;
}

interface MetaApiAccountSummary {
  _id?: string;
  id?: string;
  login?: string;
  server?: string;
  version?: number;
  state?: string;
  connectionStatus?: string;
  region?: string;
}

export function inferMarketFromSymbol(symbol: string, platform: BrokerPlatform): MarketType {
  const s = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (
    platform === "binance" ||
    platform === "bybit" ||
    platform === "coinbase" ||
    s.endsWith("USDT") ||
    s.endsWith("USDC") ||
    s.startsWith("BTC") ||
    s.startsWith("ETH") ||
    s.startsWith("SOL") ||
    s.startsWith("XRP") ||
    s.startsWith("DOGE")
  ) {
    return "crypto";
  }
  if (
    platform === "tradovate" ||
    platform === "rithmic" ||
    /^(ES|NQ|YM|RTY|CL|GC|MES|MNQ|MYM|MGC|MCL)[FGHJKMNQUVXZ]?\d{0,2}$/.test(s)
  ) {
    return "futures";
  }
  if (
    /^(EUR|GBP|USD|JPY|AUD|NZD|CAD|CHF|XAU|XAG){2}/.test(s) ||
    s.startsWith("XAU") ||
    s.startsWith("XAG") ||
    /^(US30|DJ30|NAS100|USTEC|NDX|SPX500|US500|GER40|DE40|UK100|JP225|USOIL|UKOIL)/.test(s) ||
    platform === "oanda"
  ) {
    return "forex";
  }
  if (platform === "alpaca" || platform === "ibkr") {
    return "stocks";
  }
  return "forex";
}

function toSafeIso(value: string | null | undefined, fallbackIso?: string): string {
  if (value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return fallbackIso ?? new Date().toISOString();
}

export function normalizeExternalTrade(
  raw: {
    externalId: string;
    symbol: string;
    side: string;
    quantity: number;
    entryPrice: number;
    exitPrice?: number | null;
    stopLoss?: number | null;
    takeProfit?: number | null;
    fees?: number;
    pnl?: number | null;
    openedAt: string;
    closedAt?: string | null;
    market?: MarketType;
  },
  platform: BrokerPlatform,
  connectionId: string
): NormalizedSyncedTrade {
  const symbol = raw.symbol.trim().toUpperCase();
  const market = raw.market ?? inferMarketFromSymbol(symbol, platform);
  const side: TradeSide = ["sell", "short", "s", "1", "deal_type_sell"].includes(raw.side.toLowerCase()) ? "short" : "long";
  const exitPrice = raw.exitPrice ?? null;
  const stopLoss = raw.stopLoss && raw.stopLoss > 0 ? raw.stopLoss : null;
  const takeProfit = raw.takeProfit && raw.takeProfit > 0 ? raw.takeProfit : null;
  const fees = Math.abs(raw.fees ?? 0);
  const status: "open" | "closed" = exitPrice !== null || (raw.pnl !== undefined && raw.pnl !== null) ? "closed" : "open";

  let pnl = raw.pnl ?? null;
  if (pnl === null && exitPrice !== null) {
    const { grossPnl } = calculateMultiAssetGrossPnl({
      symbol,
      market,
      side,
      entryPrice: raw.entryPrice,
      exitPrice,
      quantity: raw.quantity,
    });
    pnl = calculateNetPnl(grossPnl, fees);
  }

  const risk = calculateRiskPerTrade({
    symbol,
    market,
    entryPrice: raw.entryPrice,
    stopLoss,
    quantity: raw.quantity,
  });
  const rMultiple = pnl !== null ? calculateRMultiple(pnl, risk) : null;

  const openedIso = toSafeIso(raw.openedAt);
  const closedIso = raw.closedAt
    ? toSafeIso(raw.closedAt, openedIso)
    : status === "closed"
      ? openedIso
      : null;

  return {
    market,
    symbol,
    side,
    status,
    quantity: raw.quantity,
    entry_price: raw.entryPrice,
    exit_price: exitPrice,
    stop_loss: stopLoss,
    take_profit: takeProfit,
    fees,
    pnl,
    r_multiple: rMultiple,
    opened_at: openedIso,
    closed_at: closedIso,
    external_id: `${platform}:${connectionId.slice(0, 8)}:${raw.externalId}`,
    source: `sync:${platform}`,
  };
}

/**
 * Pairs MT4/MT5 DEAL_ENTRY_IN and DEAL_ENTRY_OUT / INOUT / OUT_BY deals by positionId so
 * every closed position has weighted entry/exit prices, SL/TP, timestamps, side, fees, and net P&L.
 */
export function pairMetaApiDealsToTrades(
  deals: MetaApiDeal[],
  platform: "mt4" | "mt5",
  connectionId: string
): NormalizedSyncedTrade[] {
  const entriesByPos = new Map<string, MetaApiDeal[]>();
  const exitsByPos = new Map<string, MetaApiDeal[]>();

  const sortedDeals = [...deals].sort((a, b) =>
    (a.time ?? "").localeCompare(b.time ?? "")
  );

  for (const d of sortedDeals) {
    if (!d.symbol || !d.volume || d.volume <= 0) continue;
    const posId = d.positionId || d.id;
    if (d.entryType === "DEAL_ENTRY_IN") {
      const arr = entriesByPos.get(posId) ?? [];
      arr.push(d);
      entriesByPos.set(posId, arr);
    } else if (
      d.entryType === "DEAL_ENTRY_OUT" ||
      d.entryType === "DEAL_ENTRY_INOUT" ||
      d.entryType === "DEAL_ENTRY_OUT_BY"
    ) {
      const arr = exitsByPos.get(posId) ?? [];
      arr.push(d);
      exitsByPos.set(posId, arr);
    }
  }

  const trades: NormalizedSyncedTrade[] = [];
  for (const [posId, exits] of exitsByPos.entries()) {
    const entries = entriesByPos.get(posId) ?? [];
    const firstEntry = entries[0];
    const lastExit = exits[exits.length - 1]!;

    const totalExitVol = exits.reduce((sum, x) => sum + (x.volume ?? 0), 0);
    if (totalExitVol <= 0) continue;

    const weightedExit =
      exits.reduce((sum, x) => sum + (x.price ?? 0) * (x.volume ?? 0), 0) / totalExitVol;

    const totalEntryVol = entries.reduce((sum, x) => sum + (x.volume ?? 0), 0);
    const weightedEntry =
      totalEntryVol > 0
        ? entries.reduce((sum, x) => sum + (x.price ?? 0) * (x.volume ?? 0), 0) / totalEntryVol
        : weightedExit;

    // In MetaTrader, commission and negative swap are negative numbers; positive swap is a credit.
    const entryCosts = entries.reduce((sum, x) => sum + (x.commission ?? 0) + (x.swap ?? 0), 0);
    const exitCosts = exits.reduce((sum, x) => sum + (x.commission ?? 0) + (x.swap ?? 0), 0);
    const totalCosts = entryCosts + exitCosts;
    const totalProfit = exits.reduce((sum, x) => sum + (x.profit ?? 0), 0);
    const netPnl = Number((totalProfit + totalCosts).toFixed(2));
    const fees = Number(Math.max(0, -totalCosts).toFixed(2));

    const slCandidates = [...entries, ...exits].map((d) => d.stopLoss ?? 0).filter((v) => v > 0);
    const tpCandidates = [...entries, ...exits].map((d) => d.takeProfit ?? 0).filter((v) => v > 0);
    const stopLoss = slCandidates.length > 0 ? slCandidates[slCandidates.length - 1]! : null;
    const takeProfit = tpCandidates.length > 0 ? tpCandidates[tpCandidates.length - 1]! : null;

    const side = firstEntry
      ? firstEntry.type?.includes("SELL")
        ? "short"
        : "long"
      : lastExit.type?.includes("BUY")
        ? "short"
        : "long";

    trades.push(
      normalizeExternalTrade(
        {
          externalId: posId,
          symbol: (firstEntry?.symbol || lastExit.symbol)!,
          side,
          quantity: Number(totalExitVol.toFixed(4)),
          entryPrice: Number(weightedEntry.toFixed(6)),
          exitPrice: Number(weightedExit.toFixed(6)),
          stopLoss,
          takeProfit,
          fees,
          pnl: netPnl,
          openedAt: firstEntry?.time ?? lastExit.time ?? new Date().toISOString(),
          closedAt: lastExit.time ?? new Date().toISOString(),
        },
        platform,
        connectionId
      )
    );
  }
  return trades;
}

export function extractDepositBalanceFromDeals(deals: MetaApiDeal[]): number | null {
  const deposits = deals
    .filter((d) => d.type === "DEAL_TYPE_BALANCE" && typeof d.profit === "number" && d.profit > 0)
    .sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  if (deposits.length === 0) return null;
  // Initial deposit (or first funding event on account)
  const firstAmount = deposits[0]?.profit ?? 0;
  return firstAmount > 0 ? Number(firstAmount.toFixed(2)) : null;
}

export function mapMetaApiPositionsToTrades(
  positions: MetaApiPosition[],
  platform: "mt4" | "mt5",
  connectionId: string
): NormalizedSyncedTrade[] {
  const openTrades: NormalizedSyncedTrade[] = [];
  for (const pos of positions) {
    if (
      !pos.id ||
      !pos.symbol ||
      typeof pos.volume !== "number" ||
      !Number.isFinite(pos.volume) ||
      pos.volume <= 0 ||
      typeof pos.openPrice !== "number" ||
      !Number.isFinite(pos.openPrice) ||
      pos.openPrice <= 0
    ) {
      continue;
    }
    const isSell = String(pos.type ?? "").toUpperCase().includes("SELL");
    const fees = Number(Math.max(0, -((pos.commission ?? 0) + (pos.swap ?? 0))).toFixed(2));
    openTrades.push(
      normalizeExternalTrade(
        {
          externalId: `open-${pos.id}`,
          symbol: pos.symbol,
          side: isSell ? "short" : "long",
          quantity: Number(pos.volume.toFixed(4)),
          entryPrice: Number(pos.openPrice.toFixed(6)),
          exitPrice: null,
          stopLoss: pos.stopLoss && pos.stopLoss > 0 ? pos.stopLoss : null,
          takeProfit: pos.takeProfit && pos.takeProfit > 0 ? pos.takeProfit : null,
          fees,
          pnl: null,
          openedAt: pos.time ?? new Date().toISOString(),
          closedAt: null,
        },
        platform,
        connectionId
      )
    );
  }
  return openTrades;
}

export function generateMt5WebhookEaScript(webhookUrl: string, webhookToken: string): string {
  const safeUrl = webhookUrl.replace(/"/g, '\\"');
  const safeToken = webhookToken.replace(/"/g, '\\"');
  return `//+------------------------------------------------------------------+
//| EdgeLogAutoSync.mq5 - Free MT5 -> EdgeLog Real-Time Trade Bridge  |
//| Compile in MetaEditor (F7) & attach to any chart in MT5.          |
//| Enable: Tools -> Options -> Expert Advisors -> Allow WebRequest   |
//| Add URL: ${safeUrl}
//+------------------------------------------------------------------+
#property copyright "EdgeLog"
#property version   "1.00"
#property strict

input string EdgeLogWebhookUrl   = "${safeUrl}";
input string EdgeLogWebhookToken = "${safeToken}";
input int    PollSeconds         = 30;
input int    LookbackDays        = 90;

string SentPrefix = "EDGELOG_SENT_";

int OnInit()
{
   EventSetTimer(MathMax(10, PollSeconds));
   SyncClosedPositions();
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
}

void OnTimer()
{
   SyncClosedPositions();
}

void OnTradeTransaction(const MqlTradeTransaction& trans,
                        const MqlTradeRequest& request,
                        const MqlTradeResult& result)
{
   if(trans.type == TRADE_TRANSACTION_DEAL_ADD)
      SyncClosedPositions();
}

string FormatIsoUtc(datetime t)
{
   MqlDateTime dt;
   TimeToStruct(t, dt);
   return StringFormat("%04d-%02d-%02dT%02d:%02d:%02dZ",
                       dt.year, dt.mon, dt.day, dt.hour, dt.min, dt.sec);
}

string JsonEscape(string s)
{
   StringReplace(s, "\\\\", "\\\\\\\\");
   StringReplace(s, "\\"", "\\\\\\"");
   return s;
}

void SyncClosedPositions()
{
   datetime toTime = TimeCurrent() + 60;
   datetime fromTime = toTime - (datetime)LookbackDays * 86400;
   if(!HistorySelect(fromTime, toTime)) return;

   int total = HistoryDealsTotal();
   ulong posIds[];
   int posCount = 0;

   for(int i = 0; i < total; i++)
   {
      ulong ticket = HistoryDealGetTicket(i);
      if(ticket == 0) continue;
      long entry = HistoryDealGetInteger(ticket, DEAL_ENTRY);
      if(entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_INOUT && entry != DEAL_ENTRY_OUT_BY) continue;

      ulong posId = (ulong)HistoryDealGetInteger(ticket, DEAL_POSITION_ID);
      if(posId == 0) posId = ticket;
      string gv = SentPrefix + IntegerToString(posId);
      if(GlobalVariableCheck(gv)) continue;

      bool exists = false;
      for(int j = 0; j < posCount; j++)
         if(posIds[j] == posId) { exists = true; break; }
      if(!exists)
      {
         ArrayResize(posIds, posCount + 1);
         posIds[posCount++] = posId;
      }
   }

   if(posCount == 0) return;

   string jsonTrades = "";
   int batchCount = 0;
   ulong pushedPosIds[];

   for(int p = 0; p < posCount && batchCount < 100; p++)
   {
      ulong posId = posIds[p];
      if(!HistorySelectByPosition((long)posId)) continue;

      string symbol = "";
      string side = "long";
      double entryVol = 0, exitVol = 0, entryWeighted = 0, exitWeighted = 0;
      double totalCosts = 0, totalProfit = 0, sl = 0, tp = 0;
      datetime openedAt = 0, closedAt = 0;

      int pDeals = HistoryDealsTotal();
      for(int d = 0; d < pDeals; d++)
      {
         ulong dt = HistoryDealGetTicket(d);
         if(dt == 0) continue;
         long dEntry = HistoryDealGetInteger(dt, DEAL_ENTRY);
         long dType  = HistoryDealGetInteger(dt, DEAL_TYPE);
         double vol  = HistoryDealGetDouble(dt, DEAL_VOLUME);
         double px   = HistoryDealGetDouble(dt, DEAL_PRICE);
         double comm = HistoryDealGetDouble(dt, DEAL_COMMISSION);
         double swap = HistoryDealGetDouble(dt, DEAL_SWAP);
         double prof = HistoryDealGetDouble(dt, DEAL_PROFIT);
         double dSl  = HistoryDealGetDouble(dt, DEAL_SL);
         double dTp  = HistoryDealGetDouble(dt, DEAL_TP);
         datetime tm = (datetime)HistoryDealGetInteger(dt, DEAL_TIME);
         if(symbol == "") symbol = HistoryDealGetString(dt, DEAL_SYMBOL);

         totalCosts += comm + swap;
         totalProfit += prof;
         if(dSl > 0) sl = dSl;
         if(dTp > 0) tp = dTp;

         if(dEntry == DEAL_ENTRY_IN)
         {
            if(openedAt == 0 || tm < openedAt) openedAt = tm;
            side = (dType == DEAL_TYPE_SELL) ? "short" : "long";
            entryVol += vol;
            entryWeighted += px * vol;
         }
         else if(dEntry == DEAL_ENTRY_OUT || dEntry == DEAL_ENTRY_INOUT || dEntry == DEAL_ENTRY_OUT_BY)
         {
            if(closedAt == 0 || tm > closedAt) closedAt = tm;
            exitVol += vol;
            exitWeighted += px * vol;
         }
      }

      if(symbol == "" || exitVol <= 0) continue;
      double avgEntry = entryVol > 0 ? entryWeighted / entryVol : exitWeighted / exitVol;
      double avgExit  = exitWeighted / exitVol;
      double netPnl   = NormalizeDouble(totalProfit + totalCosts, 2);
      double fees     = NormalizeDouble(MathMax(0.0, -totalCosts), 2);
      if(openedAt == 0) openedAt = closedAt;

      string item = StringFormat(
         "{\\"externalId\\":\\"ea-%s\\",\\"symbol\\":\\"%s\\",\\"side\\":\\"%s\\",\\"quantity\\":%.4f,\\"entryPrice\\":%.6f,\\"exitPrice\\":%.6f,%s%s\\"fees\\":%.2f,\\"pnl\\":%.2f,\\"openedAt\\":\\"%s\\",\\"closedAt\\":\\"%s\\"}",
         IntegerToString(posId),
         JsonEscape(symbol),
         side,
         exitVol,
         avgEntry,
         avgExit,
         sl > 0 ? StringFormat("\\"stopLoss\\":%.6f,", sl) : "",
         tp > 0 ? StringFormat("\\"takeProfit\\":%.6f,", tp) : "",
         fees,
         netPnl,
         FormatIsoUtc(openedAt),
         FormatIsoUtc(closedAt)
      );

      if(batchCount > 0) jsonTrades += ",";
      jsonTrades += item;
      ArrayResize(pushedPosIds, batchCount + 1);
      pushedPosIds[batchCount++] = posId;
   }

   if(batchCount == 0) return;

   string body = "{\\"trades\\":[" + jsonTrades + "]}";
   char postData[], resultData[];
   string resultHeaders;
   StringToCharArray(body, postData, 0, WHOLE_ARRAY, CP_UTF8);
   if(ArraySize(postData) > 0 && postData[ArraySize(postData) - 1] == 0)
      ArrayResize(postData, ArraySize(postData) - 1);

   string headers = "Content-Type: application/json\\r\\nx-edgelog-token: " + EdgeLogWebhookToken + "\\r\\n";
   int status = WebRequest("POST", EdgeLogWebhookUrl, headers, 10000, postData, resultData, resultHeaders);

   if(status >= 200 && status < 300)
   {
      for(int k = 0; k < ArraySize(pushedPosIds); k++)
         GlobalVariableSet(SentPrefix + IntegerToString(pushedPosIds[k]), (double)TimeCurrent());
      Print("EdgeLogAutoSync: synced ", batchCount, " closed trade(s).");
   }
   else
   {
      Print("EdgeLogAutoSync error HTTP ", status, ". Ensure ", EdgeLogWebhookUrl, " is allowed in Tools -> Options -> Expert Advisors.");
   }
}
//+------------------------------------------------------------------+
`;
}

export function buildBinanceSignedQuery(params: Record<string, string | number>, apiSecret: string): string {
  const qs = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)])
  ).toString();
  const signature = crypto.createHmac("sha256", apiSecret).update(qs).digest("hex");
  return `${qs}&signature=${signature}`;
}

export function buildBybitSignature(params: {
  timestamp: string;
  apiKey: string;
  recvWindow: string;
  queryString: string;
  apiSecret: string;
}): string {
  const payload = `${params.timestamp}${params.apiKey}${params.recvWindow}${params.queryString}`;
  return crypto.createHmac("sha256", params.apiSecret).update(payload).digest("hex");
}

function getRetryDelayMs(headers: Record<string, string>, data: unknown): number {
  const headerVal = Number(headers["retry-after"]);
  if (Number.isFinite(headerVal) && headerVal > 0) {
    return Math.min(6000, Math.max(2000, headerVal * 1000));
  }
  const rec = (data as { metadata?: { recommendedRetryTime?: string | number } } | null)?.metadata?.recommendedRetryTime;
  if (typeof rec === "number" && Number.isFinite(rec)) {
    return Math.min(6000, Math.max(2000, rec * 1000));
  }
  if (typeof rec === "string") {
    const ms = new Date(rec).getTime() - Date.now();
    if (Number.isFinite(ms) && ms > 0) {
      return Math.min(6000, Math.max(2000, ms));
    }
  }
  return 3000;
}

async function getMetaApiClientDomain(token: string): Promise<string> {
  if (cachedClientDomain && Date.now() - cachedClientDomain.fetchedAt < 10 * 60_000) {
    return cachedClientDomain.domain;
  }
  try {
    const res = await httpRequest<{ domain?: string }>(
      `${METAAPI_PROV_BASE}/users/current/servers/mt-client-api`,
      { headers: { "auth-token": token }, timeoutMs: 10_000, retries: 1 }
    );
    if (res.ok && res.data?.domain) {
      cachedClientDomain = { domain: res.data.domain, fetchedAt: Date.now() };
      return res.data.domain;
    }
  } catch {
    // Fall back to standard MetaApi client domain
  }
  return "agiliumtrade.ai";
}

export async function searchKnownMtServers(
  platform: "mt4" | "mt5",
  query: string,
  tokenOverride?: string | null
): Promise<Array<{ broker: string; servers: string[] }>> {
  const token = resolveMetaApiToken(tokenOverride);
  const q = query.trim();
  if (!token || q.length < 2) return [];

  const version = platform === "mt4" ? 4 : 5;
  const res = await httpRequest<Record<string, string[]>>(
    `${METAAPI_PROV_BASE}/known-mt-servers/${version}/search?query=${encodeURIComponent(q)}`,
    { headers: { "auth-token": token }, timeoutMs: 8000, retries: 1 }
  );

  if (!res.ok || !res.data || typeof res.data !== "object") return [];
  return Object.entries(res.data).map(([broker, servers]) => ({
    broker,
    servers: Array.isArray(servers) ? servers : [],
  }));
}

async function findExistingMetaApiAccount(
  token: string,
  login: string,
  server: string,
  platform: "mt4" | "mt5"
): Promise<MetaApiAccountSummary | null> {
  const res = await httpRequest<MetaApiAccountSummary[]>(
    `${METAAPI_PROV_BASE}/users/current/accounts`,
    { headers: { "auth-token": token }, timeoutMs: 12_000, retries: 2 }
  );
  if (!res.ok || !Array.isArray(res.data)) return null;

  const targetVer = platform === "mt4" ? 4 : 5;
  return (
    res.data.find(
      (a) =>
        String(a.login ?? "").trim() === login &&
        String(a.server ?? "").trim().toLowerCase() === server.toLowerCase() &&
        (a.version === undefined || a.version === targetVer)
    ) ?? null
  );
}

export function formatMetaApiProvisioningError(params: {
  status: number;
  error?: string;
  message?: string;
  details?: string;
  server: string;
  knownServers: string[];
}): string {
  const { status, error, message, details, server, knownServers } = params;
  const raw = `${error ?? ""} ${message ?? ""} ${details ?? ""}`;
  const normalizedServer = server.trim().toLowerCase();
  const serverExistsInCatalog = knownServers.some(
    (s) => s.trim().toLowerCase() === normalizedServer
  );
  const isAuthOrConnectFailure =
    details === "E_AUTH" ||
    /not able to connect to your broker using credentials|invalid.*(password|login|credentials)|authorization failed/i.test(
      raw
    );

  if (isAuthOrConnectFailure) {
    if (serverExistsInCatalog || knownServers.length === 0) {
      return `Broker server "${server}" was reached, but login failed using those credentials${details ? ` (${details})` : ""}. Double-check your MT5 Account Number, read-only Investor Password, and that the account is still active.`;
    }
    return `Could not connect to server "${server}" (${details || "check server & credentials"}). Try one of these matching servers: ${knownServers.slice(0, 6).join(", ")}`;
  }

  if (!serverExistsInCatalog && /server|profile|notfound/i.test(raw) && knownServers.length > 0) {
    return `MetaApi could not find broker server "${server}". Try one of these matching servers: ${knownServers.slice(0, 6).join(", ")}`;
  }

  if (status === 402 || status === 403 || /limit|quota|payment|top up|subscription/i.test(raw)) {
    return "MetaApi free account quota reached on the active token. Paste your own personal MetaApi API Token (from app.metaapi.cloud) in the connection form, or download the free MT5 Auto-Sync EA.";
  }

  return `MetaApi provisioning failed (${status}): ${String(message || error || "Unknown error").slice(0, 220)}`;
}

export async function provisionMetaApiAccount(params: {
  name: string;
  login: string;
  investorPassword: string;
  server: string;
  platform: "mt4" | "mt5";
  metaApiToken?: string | null;
}): Promise<string> {
  const token = resolveMetaApiToken(params.metaApiToken);
  if (!token) {
    throw new Error(
      "No MetaApi API Token configured. Paste your personal MetaApi token in the MT4/MT5 connection form or configure METAAPI_TOKEN on the server."
    );
  }

  const login = params.login.trim();
  const server = params.server.trim();

  if (!/^\d+$/.test(login)) {
    throw new Error("MetaTrader Account Number must contain digits only (e.g., 20528635).");
  }
  if (!server) {
    throw new Error("Exact MetaTrader broker server name is required (e.g., FundingPips-SIM or FTMO-Server3).");
  }

  // Reuse an existing MetaApi account if already provisioned for this login + server
  const existing = await findExistingMetaApiAccount(token, login, server, params.platform);
  const existingId = existing ? (existing._id ?? existing.id ?? null) : null;
  if (existingId) {
    // Only update/deploy if the cloud terminal isn't already healthy and connected (avoid forcing a 2-3m container restart)
    if (existing?.state !== "DEPLOYED" || existing?.connectionStatus !== "CONNECTED") {
      await httpRequest(`${METAAPI_PROV_BASE}/users/current/accounts/${existingId}`, {
        method: "PUT",
        headers: { "auth-token": token, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: params.name,
          password: params.investorPassword,
          server,
        }),
        timeoutMs: 25_000,
        retries: 1,
      }).catch(() => undefined);

      const action =
        existing?.state === "DEPLOY_FAILED" || existing?.state === "REDEPLOY_FAILED"
          ? "redeploy"
          : "deploy";
      if (existing?.state !== "DEPLOYED") {
        await httpRequest(`${METAAPI_PROV_BASE}/users/current/accounts/${existingId}/${action}`, {
          method: "POST",
          headers: { "auth-token": token },
          timeoutMs: 20_000,
          retries: 1,
        }).catch(() => undefined);
      }
    }

    return existingId;
  }

  // MetaApi strictly requires a 32-character transaction-id header
  const txId = crypto.randomUUID().replace(/-/g, "");
  const payload = JSON.stringify({
    name: params.name,
    type: "cloud-g2",
    login,
    password: params.investorPassword,
    server,
    platform: params.platform,
    manualTrades: true,
    magic: 0,
    reliability: "regular",
  });

  // MetaApi auto-discovery commonly takes ~31s per POST across 2–3 attempts (~70s total)
  const deadlineMs = Date.now() + 125_000;
  let attempt = 0;

  while (Date.now() < deadlineMs && attempt < 20) {
    attempt += 1;
    let res: Awaited<
      ReturnType<
        typeof httpRequest<{ id?: string; error?: string; message?: string; details?: string }>
      >
    >;
    try {
      res = await httpRequest<{ id?: string; error?: string; message?: string; details?: string }>(
        `${METAAPI_PROV_BASE}/users/current/accounts`,
        {
          method: "POST",
          headers: {
            "auth-token": token,
            "Content-Type": "application/json",
            Accept: "application/json",
            "transaction-id": txId,
          },
          body: payload,
          timeoutMs: 45_000,
          retries: 0,
        }
      );
    } catch (err) {
      if (/timeout|ETIMEDOUT|ECONNRESET|socket/i.test(String(err)) && Date.now() < deadlineMs - 5000) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        continue;
      }
      throw err;
    }

    if (res.status === 202 || res.status === 502 || res.status === 503 || res.status === 504) {
      const waitMs = getRetryDelayMs(res.headers, res.data);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      continue;
    }

    if (!res.ok) {
      const msg = res.data?.message || res.rawText || `HTTP ${res.status}`;
      const rawErr = `${res.data?.error ?? ""} ${msg} ${res.data?.details ?? ""}`;
      let knownServers: string[] = [];
      if (/server|profile|notfound|credentials|connect/i.test(rawErr)) {
        const prefix = server.split(/[-_ ]/)[0] ?? server;
        const matches = await searchKnownMtServers(params.platform, prefix, token).catch(() => []);
        knownServers = matches.flatMap((m) => m.servers);
      }
      throw new Error(
        formatMetaApiProvisioningError({
          status: res.status,
          error: res.data?.error,
          message: msg,
          details: res.data?.details,
          server,
          knownServers,
        })
      );
    }

    if (res.data?.error) {
      throw new Error(`MetaApi provisioning failed: ${res.data.message || res.data.error}`);
    }

    if (typeof res.data?.id === "string" && res.data.id.length > 0) {
      await httpRequest(`${METAAPI_PROV_BASE}/users/current/accounts/${res.data.id}/deploy`, {
        method: "POST",
        headers: { "auth-token": token },
        timeoutMs: 20_000,
        retries: 1,
      }).catch(() => undefined);
      return res.data.id;
    }
  }

  // Final check in case MetaApi finished creating the account just as polling elapsed
  const createdAcc = await findExistingMetaApiAccount(token, login, server, params.platform);
  const createdId = createdAcc ? (createdAcc._id ?? createdAcc.id ?? null) : null;
  if (createdId) {
    if (createdAcc?.state !== "DEPLOYED") {
      await httpRequest(`${METAAPI_PROV_BASE}/users/current/accounts/${createdId}/deploy`, {
        method: "POST",
        headers: { "auth-token": token },
        timeoutMs: 20_000,
        retries: 1,
      }).catch(() => undefined);
    }
    return createdId;
  }

  throw new Error(
    "MetaApi is still validating your broker server. Wait 30 seconds and click Connect again."
  );
}

export function isMetaApiPendingHistoryResponse(status: number, message: string): boolean {
  return (
    status === 202 ||
    status === 404 ||
    status === 503 ||
    status === 504 ||
    /synchroniz|not connected to broker|TimeoutError/i.test(message)
  );
}

export async function deleteMetaApiAccount(
  externalAccountId: string | null | undefined,
  tokenOverride?: string | null
): Promise<void> {
  const token = resolveMetaApiToken(tokenOverride);
  if (!token || !externalAccountId) return;
  await httpRequest(`${METAAPI_PROV_BASE}/users/current/accounts/${externalAccountId}`, {
    method: "DELETE",
    headers: { "auth-token": token },
    timeoutMs: 10_000,
    retries: 1,
  }).catch(() => undefined);
}

export async function fetchAdapterSyncBundle(
  connection: BrokerConnectionRecord,
  decryptedSecret: string | null
): Promise<AdapterSyncBundle> {
  // 1. MT4 / MT5 via MetaApi Cloud (dynamic domain discovery + deploy polling + paginated deals + open positions)
  if (connection.platform === "mt5" || connection.platform === "mt4") {
    const decoded = decodeMtSecret(decryptedSecret);
    const token = resolveMetaApiToken(decoded.metaApiToken);
    if (!token) {
      throw new Error(
        "No MetaApi API Token configured. Paste your personal MetaApi token in the MT4/MT5 connection form or use the free MT5 Auto-Sync EA."
      );
    }

    let accountId = connection.external_account_id;
    if (!accountId && decoded.investorPassword && connection.server_name) {
      accountId = await provisionMetaApiAccount({
        name: `${connection.firm_name} #${connection.account_login}`,
        login: connection.account_login,
        investorPassword: decoded.investorPassword,
        server: connection.server_name,
        platform: connection.platform,
        metaApiToken: decoded.metaApiToken,
      });
    }

    if (!accountId) {
      throw new Error(
        "This MT4/MT5 connection has no MetaApi cloud terminal ID. Disconnect and reconnect it, or push trades using your Webhook URL."
      );
    }

    let metaAccount: MetaApiAccountSummary = {};
    let triggeredDeploy = false;

    for (let check = 0; check < 3; check++) {
      const metaRes = await httpRequest<MetaApiAccountSummary>(
        `${METAAPI_PROV_BASE}/users/current/accounts/${accountId}`,
        { headers: { "auth-token": token }, timeoutMs: 12_000, retries: 2 }
      );

      if (metaRes.status === 404) {
        throw new Error("MetaApi cloud account was removed or not found. Disconnect and reconnect your account.");
      }
      if (!metaRes.ok || !metaRes.data) {
        throw new Error(`Could not inspect MetaApi account (${metaRes.status})`);
      }

      metaAccount = metaRes.data;

      if ((metaAccount.state === "UNDEPLOYED" || metaAccount.state === "CREATED") && !triggeredDeploy) {
        triggeredDeploy = true;
        const deployRes = await httpRequest<{ message?: string; error?: string }>(
          `${METAAPI_PROV_BASE}/users/current/accounts/${accountId}/deploy`,
          {
            method: "POST",
            headers: { "auth-token": token },
            timeoutMs: 15_000,
            retries: 1,
          }
        );
        if (!deployRes.ok) {
          const dMsg = String(deployRes.data?.message || deployRes.rawText || "");
          if (deployRes.status === 402 || deployRes.status === 403 || /top up|billing|quota|limit/i.test(dMsg)) {
            throw new Error(
              `MetaApi blocked cloud terminal deployment (${dMsg || `HTTP ${deployRes.status}`}). Top up at app.metaapi.cloud OR click "Download MT5 EA (.mq5)" on this card to auto-sync directly from MT5 for free.`
            );
          }
        }
      } else if ((metaAccount.state === "DEPLOY_FAILED" || metaAccount.state === "REDEPLOY_FAILED") && !triggeredDeploy) {
        triggeredDeploy = true;
        const redeployRes = await httpRequest<{ message?: string; error?: string }>(
          `${METAAPI_PROV_BASE}/users/current/accounts/${accountId}/redeploy`,
          {
            method: "POST",
            headers: { "auth-token": token },
            timeoutMs: 15_000,
            retries: 1,
          }
        );
        if (!redeployRes.ok) {
          const dMsg = String(redeployRes.data?.message || redeployRes.rawText || "");
          if (redeployRes.status === 402 || redeployRes.status === 403 || /top up|billing|quota|limit/i.test(dMsg)) {
            throw new Error(
              `MetaApi blocked cloud terminal deployment (${dMsg || `HTTP ${redeployRes.status}`}). Top up at app.metaapi.cloud OR click "Download MT5 EA (.mq5)" on this card to auto-sync directly from MT5 for free.`
            );
          }
        }
      }

      if (metaAccount.state === "DEPLOYED" && metaAccount.connectionStatus === "CONNECTED") {
        break;
      }

      if (check < 2) {
        await new Promise((r) => setTimeout(r, 2500));
      }
    }

    if (
      metaAccount.state === "DEPLOY_FAILED" ||
      metaAccount.state === "REDEPLOY_FAILED" ||
      metaAccount.connectionStatus === "DISCONNECTED_FROM_BROKER"
    ) {
      throw new Error(
        `Broker server rejected login or is unreachable (${metaAccount.connectionStatus ?? metaAccount.state}). Verify your Account Number, read-only Investor Password, and exact Server (${connection.server_name ?? ""}).`
      );
    }

    if (metaAccount.state !== "DEPLOYED" || metaAccount.connectionStatus !== "CONNECTED") {
      throw new SyncPendingError(
        `MT4/MT5 cloud terminal is ${metaAccount.state === "DEPLOYED" ? "connecting to broker" : (metaAccount.state ?? "deploying").toLowerCase()} (${metaAccount.connectionStatus ?? "initializing"}). Auto-retrying sync...`
      );
    }

    const clientDomain = await getMetaApiClientDomain(token);
    const regionHost = metaAccount.region
      ? `https://mt-client-api-v1.${metaAccount.region}.${clientDomain}`
      : `https://mt-client-api-v1.${clientDomain}`;

    const startTime = connection.last_synced_at
      ? new Date(new Date(connection.last_synced_at).getTime() - 2 * 86400_000).toISOString()
      : new Date(Date.now() - 365 * 86400_000).toISOString();
    const endTime = new Date().toISOString();

    const allDeals: MetaApiDeal[] = [];
    let offset = 0;
    const pageSize = 1000;

    for (let page = 0; page < 10; page++) {
      const url = `${regionHost}/users/current/accounts/${accountId}/history-deals/time/${encodeURIComponent(startTime)}/${encodeURIComponent(endTime)}?offset=${offset}&limit=${pageSize}`;
      const res = await httpRequest<MetaApiDeal[] | { message?: string }>(url, {
        headers: { "auth-token": token },
        timeoutMs: 25_000,
        retries: 2,
      });

      if (!res.ok) {
        const msg = (res.data as { message?: string } | null)?.message ?? res.rawText;
        if (isMetaApiPendingHistoryResponse(res.status, msg)) {
          throw new SyncPendingError(
            "MetaApi is still connecting or synchronizing trade history from your broker. Retrying automatically..."
          );
        }
        throw new Error(`MetaApi history fetch failed (${res.status}): ${msg.slice(0, 180)}`);
      }

      const chunk = Array.isArray(res.data) ? res.data : [];
      allDeals.push(...chunk);
      if (chunk.length < pageSize) break;
      offset += pageSize;
    }

    // Fetch currently open positions (best-effort; do not fail deal sync if endpoint returns non-array)
    let openPositions: MetaApiPosition[] = [];
    const posRes = await httpRequest<MetaApiPosition[]>(
      `${regionHost}/users/current/accounts/${accountId}/positions`,
      { headers: { "auth-token": token }, timeoutMs: 12_000, retries: 1 }
    ).catch(() => null);
    if (posRes?.ok && Array.isArray(posRes.data)) {
      openPositions = posRes.data;
    }

    const closedTrades = pairMetaApiDealsToTrades(allDeals, connection.platform, connection.id);
    const openTrades = mapMetaApiPositionsToTrades(openPositions, connection.platform, connection.id);
    const detectedStartingBalance = extractDepositBalanceFromDeals(allDeals);

    return {
      trades: [...closedTrades, ...openTrades],
      detectedStartingBalance,
      openPositionIds: openPositions.map((p) => p.id).filter(Boolean),
      closedPositionIds: Array.from(
        new Set(
          closedTrades.map((t) => t.external_id.split(":").slice(2).join(":")).filter(Boolean)
        )
      ),
    };
  }

  const trades = await fetchNonMtTradesFromAdapter(connection, decryptedSecret);
  return {
    trades,
    detectedStartingBalance: null,
    openPositionIds: [],
    closedPositionIds: [],
  };
}

export async function fetchTradesFromAdapter(
  connection: BrokerConnectionRecord,
  decryptedSecret: string | null
): Promise<NormalizedSyncedTrade[]> {
  const bundle = await fetchAdapterSyncBundle(connection, decryptedSecret);
  return bundle.trades;
}

async function fetchNonMtTradesFromAdapter(
  connection: BrokerConnectionRecord,
  decryptedSecret: string | null
): Promise<NormalizedSyncedTrade[]> {

  // 2. Binance Futures Realized Trades (HMAC-SHA256)
  if (connection.platform === "binance") {
    if (!decryptedSecret) throw new Error("Missing Binance read-only API secret");
    const qs = buildBinanceSignedQuery({ limit: 100, timestamp: Date.now() }, decryptedSecret);
    const res = await httpRequest<
      Array<{
        id: number;
        symbol: string;
        side: string;
        qty: string;
        price: string;
        commission: string;
        realizedPnl: string;
        time: number;
      }>
    >(`https://fapi.binance.com/fapi/v1/userTrades?${qs}`, {
      headers: { "X-MBX-APIKEY": connection.account_login },
      timeoutMs: 15_000,
      retries: 2,
    });
    if (!res.ok || !Array.isArray(res.data)) {
      throw new Error(`Binance sync failed (${res.status}): ${res.rawText.slice(0, 160)}`);
    }
    return res.data.map((f) =>
      normalizeExternalTrade(
        {
          externalId: String(f.id),
          symbol: f.symbol,
          side: f.side,
          quantity: Number(f.qty),
          entryPrice: Number(f.price),
          exitPrice: Number(f.price),
          fees: Math.abs(Number(f.commission)),
          pnl: Number(f.realizedPnl),
          openedAt: new Date(f.time).toISOString(),
          closedAt: new Date(f.time).toISOString(),
          market: "crypto",
        },
        "binance",
        connection.id
      )
    );
  }

  // 3. Bybit v5 Closed PnL (HMAC-SHA256)
  if (connection.platform === "bybit") {
    if (!decryptedSecret) throw new Error("Missing Bybit read-only API secret");
    const timestamp = String(Date.now());
    const recvWindow = "5000";
    const queryString = "category=linear&limit=100";
    const sign = buildBybitSignature({
      timestamp,
      apiKey: connection.account_login,
      recvWindow,
      queryString,
      apiSecret: decryptedSecret,
    });
    const res = await httpRequest<{
      retCode?: number;
      retMsg?: string;
      result?: {
        list?: Array<{
          orderId: string;
          symbol: string;
          side: string;
          qty: string;
          avgEntryPrice: string;
          avgExitPrice: string;
          closedPnl: string;
          createdTime: string;
          updatedTime: string;
        }>;
      };
    }>(`https://api.bybit.com/v5/position/closed-pnl?${queryString}`, {
      headers: {
        "X-BAPI-API-KEY": connection.account_login,
        "X-BAPI-SIGN": sign,
        "X-BAPI-TIMESTAMP": timestamp,
        "X-BAPI-RECV-WINDOW": recvWindow,
      },
      timeoutMs: 15_000,
      retries: 2,
    });
    if (!res.ok || (res.data?.retCode !== undefined && res.data.retCode !== 0)) {
      throw new Error(`Bybit sync failed (${res.status}): ${res.data?.retMsg ?? res.rawText.slice(0, 160)}`);
    }
    return (res.data?.result?.list ?? []).map((p) =>
      normalizeExternalTrade(
        {
          externalId: p.orderId,
          symbol: p.symbol,
          side: p.side === "Buy" ? "short" : "long",
          quantity: Number(p.qty),
          entryPrice: Number(p.avgEntryPrice),
          exitPrice: Number(p.avgExitPrice),
          pnl: Number(p.closedPnl),
          openedAt: new Date(Number(p.createdTime)).toISOString(),
          closedAt: new Date(Number(p.updatedTime)).toISOString(),
          market: "crypto",
        },
        "bybit",
        connection.id
      )
    );
  }

  // 4. OANDA v20 REST API
  if (connection.platform === "oanda") {
    if (!decryptedSecret) throw new Error("Missing OANDA API token");
    const baseUrl = process.env.OANDA_API_URL || "https://api-fxpractice.oanda.com";
    const res = await httpRequest<{
      trades?: Array<{
        id: string;
        instrument: string;
        initialUnits: string;
        price: string;
        averageClosePrice?: string;
        realizedPL: string;
        openTime: string;
        closeTime?: string;
      }>;
    }>(`${baseUrl}/v3/accounts/${connection.account_login}/trades?state=CLOSED&count=200`, {
      headers: { Authorization: `Bearer ${decryptedSecret}` },
      timeoutMs: 15_000,
      retries: 2,
    });
    if (!res.ok) throw new Error(`OANDA sync failed (${res.status}): ${res.rawText.slice(0, 160)}`);
    return (res.data?.trades ?? []).map((t) => {
      const units = Number(t.initialUnits);
      return normalizeExternalTrade(
        {
          externalId: t.id,
          symbol: t.instrument.replace("_", ""),
          side: units >= 0 ? "long" : "short",
          quantity: Math.abs(units) / 100_000,
          entryPrice: Number(t.price),
          exitPrice: t.averageClosePrice ? Number(t.averageClosePrice) : null,
          pnl: Number(t.realizedPL),
          openedAt: t.openTime,
          closedAt: t.closeTime ?? t.openTime,
          market: "forex",
        },
        "oanda",
        connection.id
      );
    });
  }

  // 5. Alpaca REST API
  if (connection.platform === "alpaca") {
    if (!decryptedSecret) throw new Error("Missing Alpaca API secret");
    const baseUrl = process.env.ALPACA_API_URL || "https://paper-api.alpaca.markets";
    const res = await httpRequest<
      Array<{
        id: string;
        symbol: string;
        side: string;
        filled_qty: string;
        filled_avg_price: string | null;
        filled_at: string | null;
        created_at: string;
      }>
    >(`${baseUrl}/v2/orders?status=closed&limit=200`, {
      headers: {
        "APCA-API-KEY-ID": connection.account_login,
        "APCA-API-SECRET-KEY": decryptedSecret,
      },
      timeoutMs: 15_000,
      retries: 2,
    });
    if (!res.ok || !Array.isArray(res.data)) {
      throw new Error(`Alpaca sync failed (${res.status}): ${res.rawText.slice(0, 160)}`);
    }
    return res.data
      .filter((o) => Number(o.filled_qty) > 0 && o.filled_avg_price)
      .map((o) =>
        normalizeExternalTrade(
          {
            externalId: o.id,
            symbol: o.symbol,
            side: o.side,
            quantity: Number(o.filled_qty),
            entryPrice: Number(o.filled_avg_price),
            exitPrice: Number(o.filled_avg_price),
            openedAt: o.created_at,
            closedAt: o.filled_at ?? o.created_at,
            market: "stocks",
          },
          "alpaca",
          connection.id
        )
      );
  }

  // 6. Webhook / EA Bridge / CSV platforms
  const def = getPlatformDefinition(connection.platform);
  throw new Error(
    `${def.name} uses push Webhook Bridge or CSV import rather than cloud pull sync. Copy the Webhook Token on this card or import a CSV under /import.`
  );
}
