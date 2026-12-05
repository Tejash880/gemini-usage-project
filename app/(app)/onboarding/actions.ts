"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { normalizeTimeZone } from "@/lib/utils/format";

const onboardingSchema = z.object({
  displayName: z.string().trim().min(1, "Display name is required").max(80),
  baseCurrency: z.string().trim().min(3).max(5),
  timezone: z.string().trim().min(1),
  startingBalance: z.coerce.number().min(0, "Starting balance cannot be negative"),
  customStrategyTag: z.string().trim().max(40).optional(),
});

export async function completeOnboarding(
  input: z.infer<typeof onboardingSchema>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = onboardingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You must be signed in." };

  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: parsed.data.displayName,
      base_currency: parsed.data.baseCurrency.toUpperCase(),
      timezone: normalizeTimeZone(parsed.data.timezone),
      starting_balance: parsed.data.startingBalance,
      onboarding_completed: true,
    })
    .eq("id", user.id);

  if (error) return { ok: false, error: "Could not save profile settings." };

  if (parsed.data.customStrategyTag) {
    await supabase.from("tags").upsert(
      { user_id: user.id, name: parsed.data.customStrategyTag, kind: "strategy", color: "#4F8CFF" },
      { onConflict: "user_id,name,kind" }
    );
  }

  return { ok: true };
}
