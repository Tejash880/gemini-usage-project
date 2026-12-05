import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { ensureUserProfile } from "@/lib/supabase/profile";
import { AppShell } from "@/components/layout/app-shell";

export default async function AuthenticatedAppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const profile = await ensureUserProfile(supabase, user);

  return (
    <AppShell displayName={profile?.display_name ?? user.email ?? "Trader"} plan={profile?.plan === "pro" ? "pro" : "free"}>
      {children}
    </AppShell>
  );
}
