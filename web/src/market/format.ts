// formatPrice keeps five significant digits, and none after the point
// from 1000 up: 7,066 · 77.730 · 4.8830.
export function formatPrice(v: number | null, locale: string): string {
  if (v === null) return "–";
  const opts: Intl.NumberFormatOptions =
    Math.abs(v) >= 1000
      ? { maximumFractionDigits: 0 }
      : { minimumSignificantDigits: 5, maximumSignificantDigits: 5 };
  return new Intl.NumberFormat(locale, opts).format(v);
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
