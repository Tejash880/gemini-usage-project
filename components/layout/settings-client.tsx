"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CreditCard, Download, Smartphone, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { createTagAction, deleteTagAction } from "@/app/(app)/trades/actions";
import { PLAN_LIMITS } from "@/lib/plans/limits";
import { formatDateDisplay, normalizeTimeZone } from "@/lib/utils/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AiUsage, Profile, Tag, TagKind } from "@/types/database";

const COMMON_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

interface SettingsClientProps {
  profile: Profile;
  tags: Tag[];
  usage: AiUsage | null;
  tradesThisMonth: number;
}

export function SettingsClient({ profile, tags, usage, tradesThisMonth }: SettingsClientProps) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(profile.display_name ?? "");
  const [currency, setCurrency] = useState(profile.base_currency);
  const [timezone, setTimezone] = useState(normalizeTimeZone(profile.timezone));
  const [startingBalance, setStartingBalance] = useState(String(profile.starting_balance));
  const [emailReports, setEmailReports] = useState(profile.weekly_report_email_enabled);
  const [savingProfile, setSavingProfile] = useState(false);

  const [newTagName, setNewTagName] = useState("");
  const [newTagKind, setNewTagKind] = useState<TagKind>("strategy");
  const [newTagColor, setNewTagColor] = useState("#4F8CFF");
  const [addingTag, setAddingTag] = useState(false);

  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const validTz = normalizeTimeZone(timezone);
    if (timezone.trim() !== validTz && timezone.trim() !== "Asia/Calcutta") {
      setTimezone(validTz);
      toast.info(`Normalized unrecognized timezone to "${validTz}".`);
    }
    const cleanCurrency = /^[A-Za-z]{3}$/.test(currency.trim()) ? currency.trim().toUpperCase() : "USD";
    if (cleanCurrency !== currency.trim().toUpperCase()) {
      setCurrency(cleanCurrency);
    }
    const parsedBalance = Number(startingBalance);
    const safeBalance = Number.isFinite(parsedBalance) && parsedBalance >= 0 ? parsedBalance : 0;
    setSavingProfile(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("profiles")
      .update({
        display_name: displayName.trim(),
        base_currency: cleanCurrency,
        timezone: validTz,
        starting_balance: safeBalance,
        weekly_report_email_enabled: emailReports,
      })
      .eq("id", profile.id);

    setSavingProfile(false);
    if (error) toast.error(error.message);
    else {
      toast.success("Settings saved.");
      router.refresh();
    }
  }

  async function handleAddTag(e: React.FormEvent) {
    e.preventDefault();
    if (addingTag) return;
    setAddingTag(true);
    try {
      const res = await createTagAction({ name: newTagName, kind: newTagKind, color: newTagColor });
      if (!res.ok) toast.error(res.error);
      else {
        setNewTagName("");
        toast.success("Tag added.");
        router.refresh();
      }
    } finally {
      setAddingTag(false);
    }
  }

  async function handleDeleteTag(id: string) {
    const res = await deleteTagAction(id);
    if (!res.ok) toast.error(res.error);
    else router.refresh();
  }

  async function handleDeleteAccount() {
    if (deleteConfirm !== "DELETE") {
      toast.error('Type "DELETE" to confirm account deletion.');
      return;
    }
    setDeleting(true);
    const res = await fetch("/api/account/delete", { method: "DELETE" });
    if (!res.ok) {
      toast.error("Failed to delete account.");
      setDeleting(false);
      return;
    }
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.href = "/";
  }

  const limits = PLAN_LIMITS[profile.plan];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        {installEvent && (
          <Button variant="secondary" size="sm" onClick={() => installEvent.prompt()}>
            <Smartphone className="h-4 w-4" />
            Install EdgeLog App
          </Button>
        )}
      </div>

      {/* Profile */}
      <Card>
        <CardHeader>
          <CardTitle>Profile &amp; Account Defaults</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveProfile} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="s_name">Display Name</Label>
              <Input id="s_name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s_currency">Base Currency</Label>
              <Input id="s_currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className="uppercase" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s_tz">Timezone</Label>
              <Input id="s_tz" list="settings-tz-options" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
              <datalist id="settings-tz-options">
                {COMMON_TIMEZONES.map((tz) => <option key={tz} value={tz} />)}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s_bal">Starting Balance</Label>
              <Input id="s_bal" type="number" step="0.01" className="font-mono tabular-nums" value={startingBalance} onChange={(e) => setStartingBalance(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={emailReports} onChange={(e) => setEmailReports(e.target.checked)} />
              Receive weekly AI report by email
            </label>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={savingProfile}>{savingProfile ? "Saving..." : "Save Profile"}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Plan & Usage */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-accent" />
            Plan &amp; Usage (Free — All Features Unlocked)
          </CardTitle>
          <CardDescription>
            Status: {profile.subscription_status ?? "Free tier"}
            {profile.current_period_end && ` · Renews ${formatDateDisplay(profile.current_period_end, profile.timezone)}`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <UsageBox label="Trades this month" used={tradesThisMonth} limit={limits.tradesPerMonth} />
            <UsageBox label="AI Trade Reviews" used={usage?.reviews_used ?? 0} limit={limits.aiReviewsPerMonth} />
            <UsageBox label="AI Pattern Scans" used={usage?.patterns_used ?? 0} limit={limits.aiPatternsPerMonth} />
            <UsageBox label="AI Chat Messages" used={usage?.chat_used ?? 0} limit={limits.aiChatMessagesPerMonth} />
          </div>
          <p className="text-xs text-profit">
            All EdgeLog features—unlimited trades, full analytics, Gemini AI coaching, weekly reports, and broker sync—are currently free and unlocked.
          </p>
        </CardContent>
      </Card>

      {/* Tags */}
      <Card>
        <CardHeader>
          <CardTitle>Tags Management</CardTitle>
          <CardDescription>Create or remove strategy, emotion, and mistake tags.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleAddTag} className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[160px] space-y-1">
              <Label htmlFor="tag_name">New Tag</Label>
              <Input id="tag_name" placeholder="e.g., VWAP Bounce" value={newTagName} onChange={(e) => setNewTagName(e.target.value)} />
            </div>
            <select aria-label="Tag kind" value={newTagKind} onChange={(e) => setNewTagKind(e.target.value as TagKind)} className="h-11 rounded-md border border-border bg-bg px-3 py-2 text-xs leading-normal text-text-primary">
              <option value="strategy">Strategy</option>
              <option value="emotion">Emotion</option>
              <option value="mistake">Mistake</option>
            </select>
            <input aria-label="Tag color" type="color" value={newTagColor} onChange={(e) => setNewTagColor(e.target.value)} className="h-11 w-12 cursor-pointer rounded border border-border bg-bg p-1" />
            <Button type="submit" disabled={addingTag || !newTagName.trim()}>
              {addingTag ? "Adding..." : "Add Tag"}
            </Button>
          </form>

          <div className="flex flex-wrap gap-2">
            {tags.map((t) => (
              <span key={t.id} className="inline-flex items-center gap-2 rounded-full border border-border bg-bg px-3 py-1 text-xs">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: t.color ?? "#4F8CFF" }} />
                <span>{t.name}</span>
                <span className="text-[10px] uppercase text-text-secondary">{t.kind}</span>
                <button type="button" aria-label={`Delete ${t.name}`} onClick={() => handleDeleteTag(t.id)} className="text-text-secondary hover:text-loss">
                  ×
                </button>
              </span>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Data Export & Delete Account */}
      <Card className="border-loss/30">
        <CardHeader>
          <CardTitle>Data &amp; Privacy</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div>
            <Button asChild variant="secondary">
              <a href="/api/account/export" download>
                <Download className="h-4 w-4" />
                Export All Trades (CSV)
              </a>
            </Button>
          </div>
          <div className="border-t border-border pt-4 space-y-2">
            <div className="text-sm font-medium text-loss">Danger Zone: Delete Account</div>
            <p className="text-xs text-text-secondary">
              Permanently deletes your profile, all trades, screenshots, and AI history. Type DELETE to confirm.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Confirm delete"
                placeholder="Type DELETE"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                className="max-w-xs font-mono"
              />
              <Button variant="danger" onClick={handleDeleteAccount} disabled={deleting}>
                <Trash2 className="h-4 w-4" />
                {deleting ? "Deleting..." : "Delete Account"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function UsageBox({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  return (
    <div className="rounded-md border border-border bg-bg p-3">
      <div className="text-xs text-text-secondary">{label}</div>
      <div className="mt-1 font-mono text-base font-semibold tabular-nums">
        {used} / {limit === null ? "∞" : limit}
      </div>
    </div>
  );
}
