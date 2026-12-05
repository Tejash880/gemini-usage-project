import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { TradeListClient } from "@/components/trades/trade-list-client";
import type { Tag, Trade, TradeImage } from "@/types/database";

export default async function TradesPage() {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: tags }, { data: rawTrades }, { data: connections }] = await Promise.all([
    supabase.from("profiles").select("base_currency, timezone").eq("id", user.id).single(),
    supabase.from("tags").select("*").eq("user_id", user.id).order("name"),
    supabase
      .from("trades")
      .select("*, trade_tags(tag_id), trade_images(*)")
      .eq("user_id", user.id)
      .order("closed_at", { ascending: false, nullsFirst: true }),
    supabase
      .from("broker_connections")
      .select("id, label, firm_name, account_login, platform")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  const allImages = (rawTrades ?? []).flatMap(
    (r) => (r.trade_images as TradeImage[] | null) ?? []
  );
  const signedMap = new Map<string, string>();
  if (allImages.length > 0) {
    const paths = allImages.map((img) => img.storage_path);
    const { data: signed } = await supabase.storage
      .from("trade-images")
      .createSignedUrls(paths, 3600);
    for (const s of signed ?? []) {
      if (s.path && s.signedUrl) signedMap.set(s.path, s.signedUrl);
    }
  }

  const tagMap = new Map<string, Tag>((tags ?? []).map((t) => [t.id, t as Tag]));
  const trades: Trade[] = (rawTrades ?? []).map((row) => {
    const tagLinks = (row.trade_tags as { tag_id: string }[] | null) ?? [];
    const imgs = ((row.trade_images as TradeImage[] | null) ?? []).map((img) => ({
      ...img,
      signed_url: signedMap.get(img.storage_path),
    }));
    return {
      ...(row as unknown as Trade),
      tags: tagLinks.map((l) => tagMap.get(l.tag_id)).filter((x): x is Tag => Boolean(x)),
      images: imgs,
    };
  });

  return (
    <TradeListClient
      initialTrades={trades}
      tags={(tags ?? []) as Tag[]}
      connections={connections ?? []}
      currency={profile?.base_currency ?? "USD"}
      timezone={profile?.timezone ?? "UTC"}
    />
  );
}
