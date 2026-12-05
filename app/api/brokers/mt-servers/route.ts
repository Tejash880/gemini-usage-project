import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { searchKnownMtServers } from "@/lib/brokers/adapters";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const platform = searchParams.get("platform") === "mt4" ? "mt4" : "mt5";
  const query = (searchParams.get("q") ?? "").trim();
  if (query.length < 2) return NextResponse.json({ servers: [] });

  try {
    const tokenOverride = request.headers.get("x-metaapi-token")?.trim() || null;
    const groups = await searchKnownMtServers(platform, query, tokenOverride);
    const servers = Array.from(new Set(groups.flatMap((g) => g.servers))).slice(0, 20);
    return NextResponse.json({ servers });
  } catch {
    return NextResponse.json({ servers: [] });
  }
}
