import type { Instrument } from "../kinds/quote";

// changePct is the change from the previous close in percent, or null.
export function changePct(ins: Instrument): number | null {
  const { price, previous_close: base } = ins;
  if (price === null || base === null || base === 0) return null;
  return ((price - base) / base) * 100;
}

// trading reports whether now falls in the instrument's session.
export function trading(ins: Instrument, now: number): boolean {
  const s = ins.session;
  return s !== null && Date.parse(s.start) <= now && now < Date.parse(s.end);
}

// formatPrice writes a price in the page's locale.
export function formatPrice(price: number | null, locale: string): string {
  if (price === null) return "–";
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }).format(price);
}

// formatChange writes a change in percent, with its sign.
export function formatChange(pct: number | null, locale: string): string {
  if (pct === null) return "–";
  const signed = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
    signDisplay: "exceptZero",
  });
  return `${signed.format(pct)}%`;
}
