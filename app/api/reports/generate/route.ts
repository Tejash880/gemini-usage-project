import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { generateWeeklyReportForUser } from "@/lib/ai/weekly-report";

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const result = await generateWeeklyReportForUser(user.id);
    if (!result.created) {
      const status = result.reason === "not_pro" ? 402 : 400;
      const message =
        result.reason === "not_pro"
          ? "Weekly AI reports are included on the Pro plan."
          : "Log at least one closed trade this week before generating a report.";
      return NextResponse.json({ error: message, upgradeRequired: result.reason === "not_pro" }, { status });
    }

    return NextResponse.json({ ok: true, reportId: result.reportId });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate weekly report.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
