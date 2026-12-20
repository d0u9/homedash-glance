import type { Bar } from "../kinds/bars";

// weekOf is the Monday of a date's week, Monday to Sunday.
export function weekOf(date: string): string {
  const t = new Date(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

const known = (v: number | null): v is number => v !== null;

function mergeWeek(id: string, days: readonly Bar[]): Bar {
  const values = (k: "open" | "high" | "low" | "close" | "volume") =>
    days.map((d) => d[k]).filter(known);
  const highs = values("high");
  const lows = values("low");
  const volumes = values("volume");
  return {
    id,
    open: values("open")[0] ?? null,
    high: highs.length ? Math.max(...highs) : null,
    low: lows.length ? Math.min(...lows) : null,
    close: values("close").at(-1) ?? null,
    volume: volumes.length ? volumes.reduce((a, b) => a + b) : null,
  };
}

// weeklyBars merges daily bars into one bar a week, named by its Monday.
// Holidays are not filled in, and a week without bars has none.
export function weeklyBars(days: readonly Bar[]): Bar[] {
  const weeks = new Map<string, Bar[]>();
  for (const d of days) {
    const id = weekOf(d.id);
    const week = weeks.get(id);
    if (week) week.push(d);
    else weeks.set(id, [d]);
  }
  return Array.from(weeks, ([id, week]) => mergeWeek(id, week));
}
