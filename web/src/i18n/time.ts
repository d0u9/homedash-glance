// Calendar and clock facts computed from the clock and the data, in a
// given time zone and locale. "Today" is never sent by a producer.

const dayFormats = new Map<string, Intl.DateTimeFormat>();

// isoDate returns YYYY-MM-DD for the instant in the time zone.
export function isoDate(ms: number, timeZone?: string): string {
  const key = timeZone ?? "";
  let f = dayFormats.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayFormats.set(key, f);
  }
  return f.format(ms);
}

// clock returns the locale's HH:MM for an RFC 3339 time in the time zone.
export function clock(iso: string, locale: string, timeZone?: string): string {
  return new Date(iso).toLocaleTimeString(locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

// hour returns the locale's hour of an RFC 3339 time in the time zone.
export function hour(iso: string, locale: string, timeZone: string): string {
  return new Date(iso).toLocaleTimeString(locale, { timeZone, hour: "numeric", hourCycle: "h23" });
}

// localHour is the hour of the day, 0 to 23, of an RFC 3339 time in the
// time zone.
export function localHour(iso: string, timeZone: string): number {
  return Number(
    new Date(iso).toLocaleTimeString("en-GB", { timeZone, hour: "numeric", hourCycle: "h23" }),
  );
}

const utcDay = (date: string) => new Date(`${date}T00:00:00Z`);

// mondayIndex is the weekday of a YYYY-MM-DD date, Monday 0 … Sunday 6.
export function mondayIndex(date: string): number {
  return (utcDay(date).getUTCDay() + 6) % 7;
}

// formatDate formats a YYYY-MM-DD date in the locale; the date names a
// calendar day, so no time zone shifts it.
export function formatDate(date: string, locale: string, opts: Intl.DateTimeFormatOptions): string {
  return utcDay(date).toLocaleDateString(locale, { ...opts, timeZone: "UTC" });
}

// weekdayNames are the locale's narrow weekday names, Monday first.
export function weekdayNames(locale: string): string[] {
  // 2024-01-01 is a Monday.
  return Array.from({ length: 7 }, (_, i) =>
    formatDate(`2024-01-0${i + 1}`, locale, { weekday: "narrow" }),
  );
}

// round shows a nullable reading as a whole number, or a dash.
export function round(n: number | null): string {
  return n === null ? "–" : String(Math.round(n));
}

// daysUntil is the whole days from one YYYY-MM-DD date to another.
export function daysUntil(from: string, to: string): number {
  return Math.round((utcDay(to).getTime() - utcDay(from).getTime()) / 86_400_000);
}

// inDays says a coming day relative to today: "tomorrow", "in 8 days".
export function inDays(n: number, locale: string): string {
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(n, "day");
}

// ago is how long before now an instant was, in the largest whole unit:
// "3 hours ago".
export function ago(iso: string, now: number, locale: string): string {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (Math.abs(minutes) < 60) return fmt.format(minutes, "minute");
  if (Math.abs(minutes) < 24 * 60) return fmt.format(Math.round(minutes / 60), "hour");
  return fmt.format(Math.round(minutes / (24 * 60)), "day");
}
