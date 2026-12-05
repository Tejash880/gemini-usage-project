import { notFound, redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { TradeChartViewer } from "@/components/charts/trade-chart-viewer";
import { TradeForm } from "@/components/trades/trade-form";
import type { PlanType, Tag, Trade, TradeImage } from "@/types/database";

export default async function EditTradePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: tags }, { data: trade }] = await Promise.all([
    supabase.from("profiles").select("base_currency, plan").eq("id", user.id).single(),
    supabase.from("tags").select("*").eq("user_id", user.id).order("name"),
    supabase.from("trades").select("*, trade_tags(tag_id), trade_images(*)").eq("id", id).eq("user_id", user.id).single(),
  ]);

  if (!trade) notFound();

  const rawImages = (trade.trade_images as TradeImage[] | null) ?? [];
  const signedMap = new Map<string, string>();
  if (rawImages.length > 0) {
    const { data: signed } = await supabase.storage
      .from("trade-images")
      .createSignedUrls(rawImages.map((img) => img.storage_path), 3600);
    for (const s of signed ?? []) {
      if (s.path && s.signedUrl) signedMap.set(s.path, s.signedUrl);
    }
  }

  const tagMap = new Map<string, Tag>((tags ?? []).map((t) => [t.id, t as Tag]));
  const tagLinks = (trade.trade_tags as { tag_id: string }[] | null) ?? [];
  const enrichedTrade: Trade = {
    ...(trade as unknown as Trade),
    tags: tagLinks.map((l) => tagMap.get(l.tag_id)).filter((x): x is Tag => Boolean(x)),
    images: rawImages.map((img) => ({
      ...img,
      signed_url: signedMap.get(img.storage_path),
    })),
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Edit Trade · {enrichedTrade.symbol}</h1>
      <TradeChartViewer trade={enrichedTrade} />
      <TradeForm
        tags={(tags ?? []) as Tag[]}
        plan={(profile?.plan === "pro" ? "pro" : "free") as PlanType}
        currency={profile?.base_currency ?? "USD"}
        userId={user.id}
        initialTrade={enrichedTrade}
      />
    </div>
  );
}
