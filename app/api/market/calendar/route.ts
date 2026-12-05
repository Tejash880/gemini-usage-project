import { NextResponse } from "next/server";

export interface CalendarEventItem {
  id: string;
  title: string;
  country: string;
  date: string;
  impact: "High" | "Medium" | "Low";
  forecast: string;
  previous: string;
}

const FALLBACK_EVENTS: CalendarEventItem[] = [
  {
    id: "fallback-1",
    title: "US Core CPI / Macro Release Check",
    country: "USD",
    date: new Date(Date.now() + 3600_000 * 6).toISOString(),
    impact: "High",
    forecast: "—",
    previous: "—",
  },
];

export async function GET() {
  try {
    const res = await fetch("https://nfs.faireconomy.media/ff_calendar_thisweek.json", {
      next: { revalidate: 900 },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) {
      return NextResponse.json({ events: FALLBACK_EVENTS, live: false });
    }
    const raw = (await res.json()) as Array<{
      title?: string;
      country?: string;
      date?: string;
      impact?: string;
      forecast?: string;
      previous?: string;
    }>;

    const events: CalendarEventItem[] = (Array.isArray(raw) ? raw : [])
      .filter((e) => e.impact === "High" || e.impact === "Medium")
      .map((e, idx) => ({
        id: `${e.country ?? "GLB"}-${e.date ?? idx}-${idx}`,
        title: String(e.title ?? "Economic Release"),
        country: String(e.country ?? "USD"),
        date: String(e.date ?? new Date().toISOString()),
        impact: e.impact === "High" ? ("High" as const) : ("Medium" as const),
        forecast: String(e.forecast ?? ""),
        previous: String(e.previous ?? ""),
      }))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .slice(0, 40);

    return NextResponse.json({ events, live: true });
  } catch {
    return NextResponse.json({ events: FALLBACK_EVENTS, live: false });
  }
}
