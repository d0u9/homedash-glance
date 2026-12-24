import type { Instrument } from "../kinds/quote";

// changePct is the change from the previous close in percent, or null.
export function changePct(ins: Instrument): number | null {
  return pct(ins.price, ins.previous_close);
}

// pct is how far price is from base in percent, or null.
export function pct(price: number | null, base: number | null): number | null {
  if (price === null || base === null || base === 0) return null;
  return ((price - base) / base) * 100;
}

// trading reports whether now falls in the instrument's session.
export function trading(ins: Instrument, now: number): boolean {
  const s = ins.session;
  return s !== null && Date.parse(s.start) <= now && now < Date.parse(s.end);
}

// sessionSpan is the session's time range, widened to the first and last of
// points; undefined when they are not of this session, such as the last day's
// before the next one opens.
export function sessionSpan(
  ins: Instrument,
  points: readonly (readonly [number, number | null])[],
): [number, number] | undefined {
  const first = points[0]?.[0];
  const last = points.at(-1)?.[0];
  if (!ins.session || first === undefined || last === undefined) return undefined;
  const [start, end] = [Date.parse(ins.session.start), Date.parse(ins.session.end)];
  return start <= last && first < end ? [Math.min(start, first), Math.max(end, last)] : undefined;
}

// pairLabel names a currency pair BASE/QUOTE.
export function pairLabel(p: NonNullable<Instrument["pair"]>): string {
  return `${p.base}/${p.quote}`;
}

// inverse is a rate quoted the other way round.
export const inverse = (v: number | null) => (v === null || v === 0 ? null : 1 / v);

// invert is the instrument quoted the other way round: QUOTE/BASE.
export function invert(ins: Instrument): Instrument {
  const p = ins.pair;
  return {
    ...ins,
    pair: p && { base: p.quote, quote: p.base },
    currency: p ? p.base : ins.currency,
    price: inverse(ins.price),
    previous_close: inverse(ins.previous_close),
    day_open: inverse(ins.day_open),
    day_high: inverse(ins.day_low),
    day_low: inverse(ins.day_high),
    high_52w: inverse(ins.low_52w),
    low_52w: inverse(ins.high_52w),
    spark: { points: ins.spark.points.map(([t, v]): [string, number | null] => [t, inverse(v)]) },
    week: { points: ins.week.points.map(([t, v]): [string, number | null] => [t, inverse(v)]) },
  };
}

// delta is price less base, or null.
export const delta = (price: number | null, base: number | null) =>
  price === null || base === null ? null : price - base;
