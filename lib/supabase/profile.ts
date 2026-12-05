import type { SupabaseClient, User } from "@supabase/supabase-js";

const STARTER_TAGS = [
  { name: "Breakout", kind: "strategy", color: "#4F8CFF" },
  { name: "Pullback", kind: "strategy", color: "#38BDF8" },
  { name: "Trend Continuation", kind: "strategy", color: "#22C58B" },
  { name: "Mean Reversion", kind: "strategy", color: "#A78BFA" },
  { name: "Calm", kind: "emotion", color: "#22C58B" },
  { name: "Confident", kind: "emotion", color: "#4F8CFF" },
  { name: "FOMO", kind: "emotion", color: "#F5B946" },
  { name: "Revenge", kind: "emotion", color: "#F0566A" },
  { name: "Fear", kind: "emotion", color: "#FB923C" },
  { name: "Moved Stop", kind: "mistake", color: "#F0566A" },
  { name: "Oversized", kind: "mistake", color: "#EF4444" },
  { name: "Early Exit", kind: "mistake", color: "#F5B946" },
  { name: "Chased Entry", kind: "mistake", color: "#FB923C" },
] as const;

/**
 * Ensures an authenticated user has a matching `public.profiles` row (and starter tags
 * if none exist yet). Prevents foreign-key 23503 errors for accounts created before DB triggers.
 */
export async function ensureUserProfile(
  supabase: SupabaseClient,
  user: Pick<User, "id" | "email" | "user_metadata">
): Promise<{ display_name: string | null; plan: string } | null> {
  const { data: existing } = await supabase
    .from("profiles")
    .select("display_name, plan")
    .eq("id", user.id)
    .maybeSingle();

  if (existing) return existing;

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const rawName =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    (user.email ? user.email.split("@")[0] : "Trader");

  const { data: inserted } = await supabase
    .from("profiles")
    .upsert(
      {
        id: user.id,
        display_name: rawName,
      },
      { onConflict: "id", ignoreDuplicates: true }
    )
    .select("display_name, plan")
    .maybeSingle();

  const { count: tagCount } = await supabase
    .from("tags")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  if ((tagCount ?? 0) === 0) {
    await supabase
      .from("tags")
      .upsert(
        STARTER_TAGS.map((t) => ({ ...t, user_id: user.id })),
        { onConflict: "user_id,name,kind", ignoreDuplicates: true }
      );
  }

  if (inserted) return inserted;

  const { data: fallback } = await supabase
    .from("profiles")
    .select("display_name, plan")
    .eq("id", user.id)
    .maybeSingle();

  return fallback ?? { display_name: rawName, plan: "free" };
}
