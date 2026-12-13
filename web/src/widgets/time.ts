// Calendar facts in a given time zone, computed from the clock: "today" is
// never stored in a topic (docs/topics.md).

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

// clock returns HH:MM for an ISO time in the time zone.
export function clock(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleTimeString("zh-CN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
