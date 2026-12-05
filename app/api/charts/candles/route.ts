import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestUser } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/brokers/crypto";
import { decodeMtSecret } from "@/lib/brokers/adapters";
import {
  chooseDefaultTimeframe,
  fetchTradeCandles,
  type ChartTimeframe,
} from "@/lib/charts/candles";
import type { MarketType } from "@/types/database";

const querySchema = z.object({
  tradeId: z.string().uuid(),
  tf: z.enum(["5m", "15m", "1h", "4h", "1d"]).optional(),
});

export async function GET(request: Request) {
  const { supabase, user } = await getRequestUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    tradeId: searchParams.get("tradeId"),
    tf: searchParams.get("tf") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid tradeId or timeframe parameter" }, { status: 400 });
  }

  const { data: trade, error } = await supabase
    .from("trades")
    .select("id, symbol, market, opened_at, closed_at, connection_id")
    .eq("id", parsed.data.tradeId)
    .eq("user_id", user.id)
    .single();

  if (error || !trade) {
    return NextResponse.json({ error: "Trade not found" }, { status: 404 });
  }

  let metaApiAccountId: string | null = null;
  let metaApiToken: string | null = null;
  if (trade.connection_id) {
    const { data: conn } = await supabase
      .from("broker_connections")
      .select("external_account_id, platform, encrypted_secret")
      .eq("id", trade.connection_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (conn?.external_account_id && (conn.platform === "mt4" || conn.platform === "mt5")) {
      metaApiAccountId = conn.external_account_id;
      if (conn.encrypted_secret) {
        try {
          metaApiToken = decodeMtSecret(decryptSecret(conn.encrypted_secret)).metaApiToken;
        } catch {
          metaApiToken = null;
        }
      }
    }
  }

  const requestedTf: ChartTimeframe =
    parsed.data.tf ?? chooseDefaultTimeframe(trade.opened_at, trade.closed_at);

  const result = await fetchTradeCandles({
    symbol: trade.symbol,
    market: trade.market as MarketType,
    openedAt: trade.opened_at,
    closedAt: trade.closed_at,
    timeframe: requestedTf,
    metaApiAccountId,
    metaApiToken,
  });

  return NextResponse.json(result);
}
