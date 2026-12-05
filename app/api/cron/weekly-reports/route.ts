import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { generateWeeklyReportForUser } from "@/lib/ai/weekly-report";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: users } = await admin.from("profiles").select("id");

  let generated = 0;
  let skipped = 0;
  for (const u of users ?? []) {
    const res = await generateWeeklyReportForUser(u.id);
    if (res.created) generated += 1;
    else skipped += 1;
  }

  return NextResponse.json({ ok: true, generated, skipped });
}
