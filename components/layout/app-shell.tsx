"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  BookMarked,
  BookOpen,
  Bot,
  CheckSquare,
  Command,
  Eye,
  EyeOff,
  FileText,
  NotebookPen,
  Link2,
  LogOut,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Upload,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { en } from "@/lib/i18n/en";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import type { PlanType } from "@/types/database";

interface AppShellProps {
  children: React.ReactNode;
  displayName: string;
  plan: PlanType;
}

const DESKTOP_NAV = [
  { href: "/dashboard", label: en.nav.dashboard, icon: BarChart3 },
  { href: "/trades", label: en.nav.trades, icon: BookOpen },
  { href: "/playbooks", label: "Playbooks", icon: BookMarked },
  { href: "/import", label: en.nav.import, icon: Upload },
  { href: "/connections", label: "Connections", icon: Link2 },
  { href: "/assistant", label: en.nav.assistant, icon: Bot },
  { href: "/notebook", label: "Notebook", icon: NotebookPen },
  { href: "/reports", label: en.nav.reports, icon: FileText },
  { href: "/progress", label: "Progress", icon: CheckSquare },
  { href: "/settings", label: en.nav.settings, icon: Settings },
] as const;

const QUICK_COMMANDS = [
  { label: "Log New Trade", keywords: "add create new log trade", href: "/trades/new" },
  { label: "Go to Dashboard", keywords: "home overview kpi chart equity", href: "/dashboard" },
  { label: "Open Trade Log", keywords: "history table list trades", href: "/trades" },
  { label: "Strategy Playbooks", keywords: "playbook strategy setup rules", href: "/playbooks" },
  { label: "Brokers & MT5 Connections", keywords: "mt4 mt5 metaapi broker ea webhook sync", href: "/connections" },
  { label: "Reports & Monte Carlo", keywords: "reports stats pdf monte carlo", href: "/reports" },
  { label: "Rules & Progress Tracker", keywords: "progress rules checklist streak", href: "/progress" },
  { label: "Import CSV / Trades", keywords: "csv import upload", href: "/import" },
  { label: "Trading Notebook", keywords: "notes journal notebook", href: "/notebook" },
  { label: "AI Trading Assistant", keywords: "ai coach chat review", href: "/assistant" },
  { label: "Account Settings", keywords: "settings balance timezone billing", href: "/settings" },
] as const;

export function AppShell({ children, displayName, plan }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [moreOpen, setMoreOpen] = useState(false);
  const [privacyMode, setPrivacyMode] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("edgelog_privacy_mode") === "true";
      setPrivacyMode(saved);
      document.documentElement.dataset.privacy = saved ? "true" : "false";
    } catch {
      // Ignore storage error
    }
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setCmdQuery("");
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function togglePrivacyMode() {
    const next = !privacyMode;
    setPrivacyMode(next);
    document.documentElement.dataset.privacy = next ? "true" : "false";
    try {
      window.localStorage.setItem("edgelog_privacy_mode", String(next));
    } catch {
      // Ignore
    }
  }

  async function handleSignOut() {
    try {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith("edgelog_")) {
          window.localStorage.removeItem(key);
        }
      }
      document.documentElement.dataset.privacy = "false";
    } catch {
      // Ignore storage errors
    }
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex min-h-screen bg-bg text-text-primary">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-surface md:sticky md:top-0 md:flex md:h-screen">
        <div className="flex h-16 items-center justify-between border-b border-border px-5">
          <Link href="/dashboard" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-accent/15 text-accent">
              <Activity className="h-4 w-4" />
            </span>
            <span>{en.brand.name}</span>
          </Link>
          <span
            className={cn(
              "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
              plan === "pro" ? "bg-accent/15 text-accent" : "bg-elevated text-text-secondary"
            )}
          >
            {plan}
          </span>
        </div>

        <div className="space-y-2 p-3">
          <Button asChild className="w-full justify-start">
            <Link href="/trades/new">
              <Plus className="h-4 w-4" />
              {en.nav.addTrade}
            </Link>
          </Button>
          <div className="flex gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1 justify-between text-xs text-text-secondary"
              onClick={() => {
                setCmdQuery("");
                setPaletteOpen(true);
              }}
            >
              <span className="flex items-center gap-1.5">
                <Command className="h-3.5 w-3.5" />
                Jump
              </span>
              <kbd className="rounded border border-border bg-bg px-1 py-0.5 font-mono text-[10px]">Ctrl+K</kbd>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              aria-label="Toggle privacy blur"
              title={privacyMode ? "Show balances ($)" : "Hide balances ($***)"}
              onClick={togglePrivacyMode}
              className={cn(privacyMode && "border-accent text-accent")}
            >
              {privacyMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 space-y-1 px-3 py-1">
          {DESKTOP_NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150",
                  active
                    ? "bg-elevated text-text-primary"
                    : "text-text-secondary hover:bg-elevated/60 hover:text-text-primary"
                )}
              >
                <Icon className={cn("h-4 w-4", active ? "text-accent" : "text-text-secondary")} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border p-3">
          <div className="mb-2 truncate px-2 text-xs text-text-secondary">{displayName}</div>
          <Button variant="ghost" size="sm" className="w-full justify-start text-text-secondary" onClick={handleSignOut}>
            <LogOut className="h-4 w-4" />
            {en.nav.signOut}
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4 md:hidden">
          <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/15 text-accent">
              <Activity className="h-4 w-4" />
            </span>
            <span>{en.brand.name}</span>
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Toggle privacy blur"
              onClick={togglePrivacyMode}
              className="rounded border border-border p-1.5 text-text-secondary hover:text-text-primary"
            >
              {privacyMode ? <EyeOff className="h-4 w-4 text-accent" /> : <Eye className="h-4 w-4" />}
            </button>
            <span className="rounded bg-elevated px-2 py-0.5 text-[10px] font-semibold uppercase text-text-secondary">
              {plan}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 md:px-8 md:pb-8">
          {children}
        </main>
      </div>

      {moreOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/60 md:hidden" onClick={() => setMoreOpen(false)}>
          <div className="w-full rounded-t-xl border-t border-border bg-surface p-4 pb-8" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-text-secondary">{en.nav.more}</div>
            <div className="space-y-1">
              <Link href="/playbooks" onClick={() => setMoreOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm hover:bg-elevated">
                <BookMarked className="h-4 w-4 text-text-secondary" />
                Playbooks
              </Link>
              <Link href="/connections" onClick={() => setMoreOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm hover:bg-elevated">
                <Link2 className="h-4 w-4 text-text-secondary" />
                Connections
              </Link>
              <Link href="/import" onClick={() => setMoreOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm hover:bg-elevated">
                <Upload className="h-4 w-4 text-text-secondary" />
                {en.nav.import}
              </Link>
              <Link href="/notebook" onClick={() => setMoreOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm hover:bg-elevated">
                <NotebookPen className="h-4 w-4 text-text-secondary" />
                Notebook
              </Link>
              <Link href="/reports" onClick={() => setMoreOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm hover:bg-elevated">
                <FileText className="h-4 w-4 text-text-secondary" />
                {en.nav.reports}
              </Link>
              <Link href="/progress" onClick={() => setMoreOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm hover:bg-elevated">
                <CheckSquare className="h-4 w-4 text-text-secondary" />
                Progress
              </Link>
              <Link href="/settings" onClick={() => setMoreOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm hover:bg-elevated">
                <Settings className="h-4 w-4 text-text-secondary" />
                {en.nav.settings}
              </Link>
              <button type="button" onClick={handleSignOut} className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm text-loss hover:bg-elevated">
                <LogOut className="h-4 w-4" />
                {en.nav.signOut}
              </button>
            </div>
          </div>
        </div>
      )}

      {paletteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-24 no-print"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
              <Search className="h-4 w-4 text-text-secondary" />
              <input
                autoFocus
                placeholder="Type a command or page (e.g. playbooks, mt5, trades)..."
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const first = QUICK_COMMANDS.find((c) =>
                      `${c.label} ${c.keywords}`.toLowerCase().includes(cmdQuery.trim().toLowerCase())
                    );
                    if (first) {
                      setPaletteOpen(false);
                      router.push(first.href);
                    }
                  }
                }}
                className="w-full bg-transparent text-sm text-text-primary placeholder:text-text-secondary focus:outline-none"
              />
            </div>
            <div className="max-h-72 overflow-y-auto p-1.5">
              {QUICK_COMMANDS.filter((c) =>
                `${c.label} ${c.keywords}`.toLowerCase().includes(cmdQuery.trim().toLowerCase())
              ).map((cmd) => (
                <button
                  key={cmd.href}
                  type="button"
                  onClick={() => {
                    setPaletteOpen(false);
                    router.push(cmd.href);
                  }}
                  className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm hover:bg-elevated"
                >
                  <span>{cmd.label}</span>
                  <span className="font-mono text-xs text-text-secondary">{cmd.href}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  togglePrivacyMode();
                  setPaletteOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm text-accent hover:bg-elevated"
              >
                <span>{privacyMode ? "Disable Privacy Blur ($)" : "Enable Privacy Blur ($***)"}</span>
                <span className="font-mono text-xs text-text-secondary">Action</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <nav aria-label="Mobile navigation" className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 border-t border-border bg-surface md:hidden">
        <Link href="/dashboard" className={cn("flex flex-col items-center justify-center gap-1 text-[11px]", pathname === "/dashboard" ? "text-accent" : "text-text-secondary")}>
          <BarChart3 className="h-5 w-5" />
          <span>{en.nav.dashboard}</span>
        </Link>
        <Link href="/trades" className={cn("flex flex-col items-center justify-center gap-1 text-[11px]", pathname === "/trades" ? "text-accent" : "text-text-secondary")}>
          <BookOpen className="h-5 w-5" />
          <span>{en.nav.trades}</span>
        </Link>
        <Link href="/trades/new" className="flex flex-col items-center justify-center gap-1 text-[11px] text-accent">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-white">
            <Plus className="h-4 w-4" />
          </span>
        </Link>
        <Link href="/assistant" className={cn("flex flex-col items-center justify-center gap-1 text-[11px]", pathname === "/assistant" ? "text-accent" : "text-text-secondary")}>
          <Bot className="h-5 w-5" />
          <span>{en.nav.assistant}</span>
        </Link>
        <button type="button" onClick={() => setMoreOpen(true)} className="flex flex-col items-center justify-center gap-1 text-[11px] text-text-secondary">
          <MoreHorizontal className="h-5 w-5" />
          <span>{en.nav.more}</span>
        </button>
      </nav>
    </div>
  );
}
