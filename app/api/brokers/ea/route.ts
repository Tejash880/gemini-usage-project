import { NextResponse } from "next/server";
import { z } from "zod";
import { getRequestUser } from "@/lib/supabase/server";
import { generateMt5WebhookEaScript } from "@/lib/brokers/adapters";

export async function GET(request: Request) {
  const { supabase, user } = await getRequestUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const connectionId = searchParams.get("connectionId");
  if (!connectionId || !z.string().uuid().safeParse(connectionId).success) {
    return NextResponse.json({ error: "Valid connectionId query parameter is required" }, { status: 400 });
  }

  const { data: conn } = await supabase
    .from("broker_connections")
    .select("id, label, webhook_token")
    .eq("id", connectionId)
    .eq("user_id", user.id)
    .single();

  if (!conn) {
    return NextResponse.json({ error: "Connection not found" }, { status: 404 });
  }

  const origin = new URL(request.url).origin;
  const webhookUrl = `${origin}/api/brokers/webhook`;
  const source = generateMt5WebhookEaScript(webhookUrl, conn.webhook_token);
  const safeName = conn.label.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 32) || "EdgeLog";

  return new NextResponse(source, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="EdgeLogAutoSync_${safeName}.mq5"`,
    },
  });
}
