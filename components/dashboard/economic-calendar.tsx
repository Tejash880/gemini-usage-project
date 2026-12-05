"use client";

import { useEffect, useState } from "react";
import { CalendarClock, RefreshCw } from "lucide-react";
import { formatDateTimeDisplay } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CalendarEventItem } from "@/app/api/market/calendar/route";

export function EconomicCalendar({ timezone = "UTC" }: { timezone?: string }) {
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [live, setLive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [impactFilter, setImpactFilter] = useState<"all" | "High">("High");

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/market/calendar");
      if (!res.ok) return;
      const data = (await res.json()) as { events?: CalendarEventItem[]; live?: boolean };
      setEvents(data.events ?? []);
      setLive(Boolean(data.live));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const visible = events
    .filter((e) => (impactFilter === "High" ? e.impact === "High" : true))
    .slice(0, 14);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="h-4 w-4 text-accent" />
            High-Impact Economic Calendar
          </CardTitle>
          <CardDescription>
            Avoid unexpected slippage during NFP, CPI, FOMC &amp; Central Bank releases ({timezone}).
            {!live && " (Offline cache)"}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setImpactFilter((v) => (v === "High" ? "all" : "High"))}
            className="rounded border border-border bg-bg px-2.5 py-1 text-xs text-text-secondary hover:text-text-primary"
          >
            {impactFilter === "High" ? "High Impact Only" : "High + Medium"}
          </button>
          <Button size="sm" variant="ghost" onClick={load} disabled={loading} aria-label="Refresh calendar">
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading && events.length === 0 ? (
          <div className="py-8 text-center text-xs text-text-secondary">Loading weekly economic releases...</div>
        ) : visible.length === 0 ? (
          <div className="py-8 text-center text-xs text-text-secondary">No high-impact events found this week.</div>
        ) : (
          <div className="divide-y divide-border">
            {visible.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase",
                      ev.impact === "High" ? "bg-loss/20 text-loss" : "bg-warning/20 text-warning"
                    )}
                  >
                    {ev.impact}
                  </span>
                  <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent">
                    {ev.country}
                  </span>
                  <span className="truncate font-medium text-text-primary">{ev.title}</span>
                </div>
                <div className="flex items-center gap-4 font-mono text-[11px] text-text-secondary tabular-nums">
                  {(ev.forecast || ev.previous) && (
                    <span>
                      Fcst: <strong className="text-text-primary">{ev.forecast || "—"}</strong> · Prev: {ev.previous || "—"}
                    </span>
                  )}
                  <span>{formatDateTimeDisplay(ev.date, timezone)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
