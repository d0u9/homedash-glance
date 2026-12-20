import { isoDate } from "../i18n/time";
import type { Bar } from "../kinds/bars";
import type { Instrument } from "../kinds/quote";

// withToday adds the day in progress, which the bars leave out, from the
// quote. The bars come back as they are when they already hold that day or
// the quote has no price yet.
export function withToday(days: readonly Bar[], ins: Instrument): readonly Bar[] {
  if (ins.price === null || ins.as_of === null) return days;
  // A price from after a session, such as a rate quoted on a weekend, still
  // belongs to that session's day.
  const start = ins.session?.start;
  const asOf = Date.parse(ins.as_of);
  const day = start ? Date.parse(start) : asOf;
  const id = isoDate(Math.min(day, asOf), ins.timezone);
  const last = days.at(-1);
  if (last && last.id >= id) return days;
  const today: Bar = {
    id,
    open: ins.day_open,
    high: ins.day_high,
    low: ins.day_low,
    close: ins.price,
    volume: ins.day_volume,
  };
  return [...days, today];
}
