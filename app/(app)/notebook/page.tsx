import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/supabase/server";
import { NotebookClient, type NotebookNote } from "@/components/notebook/notebook-client";

export default async function NotebookPage() {
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/login");

  const { data } = await supabase
    .from("notebook_notes")
    .select("*")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false });

  return <NotebookClient initialNotes={(data ?? []) as NotebookNote[]} userId={user.id} />;
}
