import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { computeDashboardMetrics } from "@/lib/metrics";
import { TradeForm } from "@/components/trades/trade-form";
import type { PlanType, Tag, Trade } from "@/types/database";

export default async function NewTradePage() {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: tags }, { data: recentTrades }, { data: connections }] = await Promise.all([
    supabase.from("profiles").select("base_currency, plan, starting_balance, timezone").eq("id", user.id).single(),
    supabase.from("tags").select("*").eq("user_id", user.id).order("name"),
    supabase.from("trades").select("status, pnl, fees, opened_at, closed_at, entry_price, exit_price, stop_loss, take_profit, quantity, symbol, market, side, r_multiple").eq("user_id", user.id).order("opened_at", { ascending: false }).limit(60),
    supabase.from("broker_connections").select("id, label, platform").eq("user_id", user.id).order("created_at", { ascending: false }),
  ]);

  const metrics = computeDashboardMetrics((recentTrades ?? []) as unknown as Trade[], {
    startingBalance: Number(profile?.starting_balance ?? 0),
    timezone: profile?.timezone ?? "UTC",
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Log New Trade</h1>
        <p className="text-sm text-text-secondary">P&L and R-multiple calculate automatically as you type.</p>
      </div>
      <TradeForm
        tags={(tags ?? []) as Tag[]}
        plan={(profile?.plan === "pro" ? "pro" : "free") as PlanType}
        currency={profile?.base_currency ?? "USD"}
        userId={user.id}
        connections={connections ?? []}
        startingBalance={Number(profile?.starting_balance ?? 0)}
        todayPnl={metrics.todayPnl}
        currentLossStreak={metrics.currentLossStreak}
      />
    </div>
  );
}
