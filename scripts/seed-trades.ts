import { createClient } from "@supabase/supabase-js";
import type { MarketType, TradeSide } from "../types/database";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const targetUserId = process.env.SEED_USER_ID;

if (!url || !serviceKey || !targetUserId) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SEED_USER_ID.");
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });

const SAMPLES: { market: MarketType; symbol: string; basePrice: number; qty: number }[] = [
  { market: "stocks", symbol: "NVDA", basePrice: 135, qty: 20 },
  { market: "stocks", symbol: "AAPL", basePrice: 225, qty: 15 },
  { market: "stocks", symbol: "TSLA", basePrice: 260, qty: 10 },
  { market: "forex", symbol: "EURUSD", basePrice: 1.085, qty: 10000 },
  { market: "forex", symbol: "GBPUSD", basePrice: 1.275, qty: 10000 },
  { market: "crypto", symbol: "BTCUSDT", basePrice: 88000, qty: 0.05 },
  { market: "crypto", symbol: "ETHUSDT", basePrice: 3200, qty: 1.2 },
  { market: "futures", symbol: "ES", basePrice: 5950, qty: 1 },
  { market: "options", symbol: "SPY590C", basePrice: 4.5, qty: 100 },
];

async function run() {
  const { data: tags } = await supabase.from("tags").select("id, kind").eq("user_id", targetUserId);
  const strategies = (tags ?? []).filter((t) => t.kind === "strategy");
  const emotions = (tags ?? []).filter((t) => t.kind === "emotion");
  const mistakes = (tags ?? []).filter((t) => t.kind === "mistake");

  const now = Date.now();
  const rows = [];

  for (let i = 0; i < 300; i++) {
    const sample = SAMPLES[i % SAMPLES.length]!;
    const side: TradeSide = Math.random() > 0.45 ? "long" : "short";
    const isWin = Math.random() < 0.54;
    const riskPct = 0.01 + Math.random() * 0.01;
    const rewardMult = isWin ? 0.8 + Math.random() * 2.4 : -(0.5 + Math.random() * 0.8);

    const entry = Number((sample.basePrice * (0.95 + Math.random() * 0.1)).toFixed(4));
    const stopDelta = entry * riskPct;
    const stopLoss = Number((side === "long" ? entry - stopDelta : entry + stopDelta).toFixed(4));
    const exitDelta = stopDelta * rewardMult;
    const exit = Number((side === "long" ? entry + exitDelta : entry - exitDelta).toFixed(4));
    const takeProfit = Number((side === "long" ? entry + stopDelta * 2 : entry - stopDelta * 2).toFixed(4));
    const fees = Number((2 + Math.random() * 6).toFixed(2));
    const gross = (side === "long" ? exit - entry : entry - exit) * sample.qty;
    const pnl = Number((gross - fees).toFixed(2));
    const risk = Math.abs(entry - stopLoss) * sample.qty;
    const rMultiple = risk > 0 ? Number((pnl / risk).toFixed(2)) : null;

    const closedMs = now - Math.floor(Math.random() * 120 * 86400_000);
    const openedMs = closedMs - Math.floor((15 + Math.random() * 240) * 60_000);

    rows.push({
      user_id: targetUserId,
      market: sample.market,
      symbol: sample.symbol,
      side,
      status: "closed",
      quantity: sample.qty,
      entry_price: entry,
      exit_price: exit,
      stop_loss: stopLoss,
      take_profit: takeProfit,
      fees,
      pnl,
      r_multiple: rMultiple,
      opened_at: new Date(openedMs).toISOString(),
      closed_at: new Date(closedMs).toISOString(),
      notes: isWin ? "Followed plan and scaled out at resistance." : "Entered slightly early before confirmation.",
      lessons: isWin ? "Patience paid off." : "Wait for candle close before entry.",
      rating: isWin ? 4 : 2,
      external_id: `seed_${i + 1}`,
      source: "seed",
    });
  }

  const { data: inserted, error } = await supabase
    .from("trades")
    .upsert(rows, { onConflict: "user_id,external_id" })
    .select("id");

  if (error) {
    console.error("Seed error:", error.message);
    process.exit(1);
  }

  const tagJoins = [];
  for (const t of inserted ?? []) {
    const s = strategies[Math.floor(Math.random() * strategies.length)];
    const e = emotions[Math.floor(Math.random() * emotions.length)];
    const m = mistakes[Math.floor(Math.random() * mistakes.length)];
    if (s) tagJoins.push({ trade_id: t.id, tag_id: s.id });
    if (e) tagJoins.push({ trade_id: t.id, tag_id: e.id });
    if (m && Math.random() < 0.35) tagJoins.push({ trade_id: t.id, tag_id: m.id });
  }

  if (tagJoins.length > 0) {
    await supabase.from("trade_tags").upsert(tagJoins, { onConflict: "trade_id,tag_id" });
  }

  console.log(`Seeded ${inserted?.length ?? 0} trades for user ${targetUserId}.`);
}

run();
