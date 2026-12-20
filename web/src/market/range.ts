import type { Point } from "../chart/scale";
import type { HomedashBars } from "../kinds/bars";

// Ranges are the periods a row can show; 1D is today's session.
export const ranges = ["1D", "1W", "1M", "3M", "6M", "YTD", "1Y", "5Y", "10Y", "All"] as const;
export type Range = (typeof ranges)[number];
export type PastRange = Exclude<Range, "1D">;

// back is how far each fixed range reaches: years, months, days.
const back: Record<Exclude<PastRange, "YTD" | "All">, [number, number, number]> = {
  "1W": [0, 0, 7],
  "1M": [0, 1, 0],
  "3M": [0, 3, 0],
  "6M": [0, 6, 0],
  "1Y": [1, 0, 0],
  "5Y": [5, 0, 0],
  "10Y": [10, 0, 0],
};

// seriesPoints are a quote series' points for a chart.
export function seriesPoints(s: {
  readonly points: readonly (readonly [string, number | null])[];
}): Point[] {
  return s.points.map(([t, v]) => [Date.parse(t), v]);
}

// rangeStart is the first date a range covers, counted back from the last
// bar's date; null covers every bar.
export function rangeStart(last: string, range: PastRange): string | null {
  if (range === "All") return null;
  if (range === "YTD") return `${last.slice(0, 4)}-01-01`;
  const [y, m, d] = back[range];
  const t = new Date(`${last}T00:00:00Z`);
  t.setUTCFullYear(t.getUTCFullYear() - y, t.getUTCMonth() - m, t.getUTCDate() - d);
  return t.toISOString().slice(0, 10);
}

// rangeCloses are the known daily closes a range covers, oldest first.
export function rangeCloses(bars: HomedashBars, range: PastRange): Point[] {
  const last = bars.items.at(-1)?.id;
  if (!last) return [];
  const start = rangeStart(last, range);
  return bars.items.flatMap((b): Point[] =>
    b.close === null || (start !== null && b.id < start)
      ? []
      : [[Date.parse(`${b.id}T00:00:00Z`), b.close]],
  );
}
