import Papa from "papaparse";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const { data: trades } = await supabase
    .from("trades")
    .select("*")
    .eq("user_id", user.id)
    .order("opened_at", { ascending: false });

  const normalized = (trades ?? []).map((row) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
      if (v !== null && typeof v === "object") {
        const json = JSON.stringify(v);
        out[k] = /^[=+\-@\t\r]/.test(json) ? `'${json}` : json;
      } else if (typeof v === "string" && /^[=+\-@\t\r]/.test(v)) {
        out[k] = `'${v}`;
      } else {
        out[k] = v;
      }
    }
    return out;
  });

  const csv = Papa.unparse(normalized);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="edgelog-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
