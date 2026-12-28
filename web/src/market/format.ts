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

export type Direction = "up" | "down";

// directionOf is the way a change goes; undefined when formatChange writes it as zero.
export function directionOf(v: number | null, asAmount: boolean): Direction | undefined {
  if (v === null || (asAmount ? v === 0 : Math.abs(v) < 0.005)) return undefined;
  return v > 0 ? "up" : "down";
}

// formatChange writes how large a change is; which way it goes is ChangeMark's to show.
// Both locales use uppercase English compact suffixes.
export function formatChange(v: number | null, asAmount: boolean, locale: string): string {
  if (v === null) return "–";
  const a = Math.abs(v);
  const digits: Intl.NumberFormatOptions =
    !asAmount && a < 10
      ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      : !asAmount && a < 100
        ? { minimumFractionDigits: 1, maximumFractionDigits: 1 }
        : { notation: "compact", maximumSignificantDigits: 3 };
  const n = new Intl.NumberFormat(digits.notation === "compact" ? "en" : locale, {
    signDisplay: "never",
    ...digits,
  }).format(v);
  return asAmount ? n : `${n}%`;
}
