import type { Day } from "../kinds/calendar";

// A month is YYYY-MM. These are the calendar's month facts; dates are
// calendar days, so no time zone shifts them.

// addMonths is the month n months after month (n may be negative).
export function addMonths(month: string, n: number): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

// plainDays are a month's days with no calendar facts, for months no
// data covers: the grid still shows dates and weekdays.
export function plainDays(month: string): Day[] {
  const n = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();
  return Array.from({ length: n }, (_, i) => ({
    id: `${month}-${String(i + 1).padStart(2, "0")}`,
    lunar: null,
    solar_term: null,
    festivals: [],
    holidays: [],
  }));
}

// monthDays are a month's days from the first source that covers the
// whole month, or plain days.
export function monthDays(month: string, sources: readonly (readonly Day[])[]): Day[] {
  const want = plainDays(month).length;
  for (const items of sources) {
    const days = items.filter((d) => d.id.startsWith(`${month}-`));
    if (days.length === want) return days;
  }
  return plainDays(month);
}
