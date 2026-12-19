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

// Both locales use uppercase English compact suffixes for changes.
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
    signDisplay: "exceptZero",
    ...digits,
  }).format(v);
  return asAmount ? n : `${n}%`;
}
