"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpen, FolderPlus, Plus, Search, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";

export interface NotebookNote {
  id: string;
  folder: string;
  title: string;
  content: string;
  is_favorite: boolean;
  is_trashed: boolean;
  note_date: string;
  updated_at: string;
}

const DEFAULT_FOLDERS = ["Trade Notes", "Daily Journal", "Session Notes", "My notes"];

export function NotebookClient({ initialNotes, userId }: { initialNotes: NotebookNote[]; userId: string }) {
  const [notes, setNotes] = useState<NotebookNote[]>(initialNotes);
  const [folders, setFolders] = useState<string[]>(() => {
    const custom = Array.from(new Set(initialNotes.map((n) => n.folder)));
    return Array.from(new Set([...DEFAULT_FOLDERS, ...custom]));
  });
  const [activeFolder, setActiveFolder] = useState<string>("All");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialNotes[0]?.id ?? null);
  const [newFolderName, setNewFolderName] = useState("");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [creatingNote, setCreatingNote] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const visibleNotes = notes.filter((n) => {
    if (activeFolder === "Trash") return n.is_trashed;
    if (n.is_trashed) return false;
    if (activeFolder === "Favorites" && !n.is_favorite) return false;
    if (activeFolder !== "All" && activeFolder !== "Favorites" && n.folder !== activeFolder) return false;
    if (search && !`${n.title} ${n.content}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const selected = notes.find((n) => n.id === selectedId) ?? visibleNotes[0] ?? null;

  async function persistNotePatch(noteId: string, patch: Partial<NotebookNote>) {
    setSaveState("saving");
    const supabase = createClient();
    const { error } = await supabase
      .from("notebook_notes")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", noteId)
      .eq("user_id", userId);
    if (error) {
      toast.error("Failed to save note.");
      setSaveState("idle");
    } else {
      setSaveState("saved");
    }
  }

  async function createNote(folder: string) {
    if (creatingNote) return;
    setCreatingNote(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("notebook_notes")
        .insert({
          user_id: userId,
          folder: folder === "All" || folder === "Favorites" || folder === "Trash" ? "My notes" : folder,
          title: "Untitled note",
          content: "",
        })
        .select("*")
        .single();

      if (error || !data) { toast.error("Could not create note."); return; }
      setNotes((prev) => [data as NotebookNote, ...prev]);
      setSelectedId(data.id);
      if (activeFolder === "Trash") setActiveFolder("All");
      toast.success("Note created.");
    } finally {
      setCreatingNote(false);
    }
  }

  function updateSelected(patch: Partial<NotebookNote>, immediate = false) {
    if (!selected) return;
    const noteId = selected.id;
    setNotes((prev) => prev.map((n) => (n.id === noteId ? { ...n, ...patch } : n)));

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (immediate) {
      void persistNotePatch(noteId, patch);
      return;
    }

    setSaveState("saving");
    saveTimerRef.current = setTimeout(() => {
      void persistNotePatch(noteId, patch);
    }, 450);
  }

  async function deleteForever(noteId: string) {
    const supabase = createClient();
    const { error } = await supabase
      .from("notebook_notes")
      .delete()
      .eq("id", noteId)
      .eq("user_id", userId);
    if (error) {
      toast.error("Could not delete note.");
      return;
    }
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    if (selectedId === noteId) setSelectedId(null);
    toast.success("Note permanently deleted.");
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Notebook</h1>
        <Button size="sm" onClick={() => createNote(activeFolder)} disabled={creatingNote}>
          <Plus className="h-4 w-4" /> {creatingNote ? "Creating..." : "New Note"}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Folders & Note List Sidebar */}
        <Card className="space-y-4 p-4 lg:col-span-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-secondary" />
            <Input placeholder="Search notes..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>

          <div className="space-y-1 text-xs">
            <button type="button" onClick={() => setActiveFolder("All")} className={cn("flex w-full items-center justify-between rounded px-2.5 py-2", activeFolder === "All" ? "bg-elevated text-text-primary" : "text-text-secondary hover:bg-elevated/50")}>
              <span>All notes</span>
              <span>{notes.filter((n) => !n.is_trashed).length}</span>
            </button>
            <button type="button" onClick={() => setActiveFolder("Favorites")} className={cn("flex w-full items-center justify-between rounded px-2.5 py-2", activeFolder === "Favorites" ? "bg-elevated text-text-primary" : "text-text-secondary hover:bg-elevated/50")}>
              <span className="flex items-center gap-2"><Star className="h-3.5 w-3.5 text-warning" /> Favorites</span>
              <span>{notes.filter((n) => n.is_favorite && !n.is_trashed).length}</span>
            </button>
            {folders.map((f) => (
              <div key={f} className={cn("flex items-center justify-between rounded px-2.5 py-2", activeFolder === f ? "bg-elevated text-text-primary" : "text-text-secondary hover:bg-elevated/50")}>
                <button type="button" onClick={() => setActiveFolder(f)} className="flex-1 text-left">{f}</button>
                <button type="button" onClick={() => createNote(f)} aria-label={`Add note to ${f}`} className="text-text-secondary hover:text-accent"><Plus className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            <div className="flex gap-1.5 pt-1">
              <Input aria-label="New folder name" placeholder="New folder..." value={newFolderName} onChange={(e) => setNewFolderName(e.target.value)} className="h-8 text-xs" />
              <Button size="sm" variant="secondary" aria-label="Create folder" onClick={() => { if (!newFolderName.trim()) return; setFolders((p) => Array.from(new Set([...p, newFolderName.trim()]))); setNewFolderName(""); }}>
                <FolderPlus className="h-3.5 w-3.5" />
              </Button>
            </div>
            <button type="button" onClick={() => setActiveFolder("Trash")} className={cn("flex w-full items-center justify-between rounded px-2.5 py-2 pt-3 border-t border-border", activeFolder === "Trash" ? "bg-elevated text-loss" : "text-text-secondary hover:bg-elevated/50")}>
              <span className="flex items-center gap-2"><Trash2 className="h-3.5 w-3.5" /> Trash</span>
              <span>{notes.filter((n) => n.is_trashed).length}</span>
            </button>
          </div>

          <div className="border-t border-border pt-3 space-y-1.5 max-h-72 overflow-y-auto">
            {visibleNotes.length === 0 ? (
              <p className="py-4 text-center text-xs text-text-secondary">No notes in this folder.</p>
            ) : (
              visibleNotes.map((n) => (
                <button key={n.id} type="button" onClick={() => setSelectedId(n.id)} className={cn("w-full rounded-md border p-2.5 text-left text-xs transition", selected?.id === n.id ? "border-accent bg-elevated" : "border-border bg-bg hover:bg-elevated/50")}>
                  <div className="font-medium truncate">{n.title || "Untitled"}</div>
                  <div className="mt-0.5 text-[10px] text-text-secondary">{n.folder} · {n.note_date}</div>
                </button>
              ))
            )}
          </div>
        </Card>

        {/* Note Editor */}
        <Card className="flex min-h-[540px] flex-col p-5 lg:col-span-8">
          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center text-text-secondary">
              <BookOpen className="mb-2 h-8 w-8 opacity-60" />
              <p className="text-sm">Select a note to view or create a new Daily Journal / Trade Note.</p>
            </div>
          ) : (
            <div className="flex flex-1 flex-col space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <Input
                  value={selected.title}
                  onChange={(e) => updateSelected({ title: e.target.value })}
                  className="max-w-md border-none bg-transparent px-0 text-lg font-semibold focus-visible:ring-0"
                />
                <div className="flex items-center gap-2">
                  {saveState !== "idle" && (
                    <span className="text-[11px] text-text-secondary">
                      {saveState === "saving" ? "Saving..." : "Saved"}
                    </span>
                  )}
                  <Button size="sm" variant="ghost" aria-label={selected.is_favorite ? "Remove from favorites" : "Add to favorites"} onClick={() => updateSelected({ is_favorite: !selected.is_favorite }, true)}>
                    <Star className={cn("h-4 w-4", selected.is_favorite && "fill-warning text-warning")} />
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => updateSelected({ is_trashed: !selected.is_trashed }, true)}>
                    {selected.is_trashed ? "Restore" : "Trash"}
                  </Button>
                  {selected.is_trashed && (
                    <Button size="sm" variant="danger" onClick={() => deleteForever(selected.id)}>
                      Delete Forever
                    </Button>
                  )}
                </div>
              </div>
              <textarea
                value={selected.content}
                onChange={(e) => updateSelected({ content: e.target.value })}
                placeholder="Write your daily market plan, pre-session mindset, trade reflections, or post-session review..."
                className="flex-1 w-full resize-none rounded-md border border-border bg-bg p-4 text-sm leading-relaxed text-text-primary focus:border-accent focus:outline-none"
              />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
