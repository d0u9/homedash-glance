import { en } from "./en";
import { zhCN } from "./zh-CN";

// WeatherGroup names a range of WMO weather codes; widgets map codes to
// groups and catalogs name the groups.
export type WeatherGroup =
  | "clear"
  | "mainlyClear"
  | "partlyCloudy"
  | "overcast"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "showers"
  | "snowShowers"
  | "thunderstorm"
  | "unknown";

// Catalog is every piece of text the page shows. Templates hold {name}
// placeholders that fill replaces. Dates, weekdays and numbers come from
// Intl in the catalog's locale, not from here.
export interface Catalog {
  plugins?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  locale: string;
  connecting: string;
  reconnecting: string;
  disconnected: string;
  noWidgets: string;
  unknownWidget: string; // {type}
  wrongSize: string; // {type} {size} {sizes}
  missingBinding: string; // {name}
  configError: string; // {message}
  option: { integerRange: string; string: string; boolean: string; unknown: string }; // {name} {min} {max}
  widgetFailed: string;
  pluginVersion: string;
  pluginsFailed: string;
  wholeKind: string;
  wrongKind: string; // {source} {contract} {kind}
  status: {
    noData: string;
    stale: string;
    missing: string;
    invalid: string;
    updated: string;
    justUpdated: string;
    acquisition: string;
  };
  calendar: {
    off: string;
    workday: string;
    leap: string;
    lunarMonths: readonly string[]; // 12 names, month 1 first
    lunarDays: readonly string[]; // 30 names, day 1 first
    nextTerm: string;
    coming: string;
    today: string;
    jump: string;
    previous: string;
    next: string;
    previousMark: string;
    nextMark: string;
  };
  weather: Record<WeatherGroup, string> & {
    feelsLike: string; // {t}
    humidity: string; // {v}
    wind: string; // {v}
    uv: string; // {v}
    aqi: string; // {v}
    highLow: string; // {hi} {lo}
    sunrise: string;
    sunset: string;
    uvIndex: string;
    air: string;
    now: string;
  };
  quote: {
    trading: string;
    closed: string;
    flip: string;
    flipMark: string;
    asPercent: string;
    asAmount: string;
    pctMark: string;
    amountMark: string;
  };
  market: {
    stocks: string;
    rates: string;
    others: string;
    markets: string;
    allMarkets: string;
    day: string;
    year: string;
    all: string;
    price: string;
    elder: string;
    impulse: string;
    bullish: string;
    bearish: string;
    neutral: string;
    macd: string;
    signal: string;
    histogram: string;
    histogramSwitch: string;
    chartFailed: string;
    full: string;
    exitFull: string;
    chartBy: string;
    back: string;
    last: string;
    previousClose: string;
    open: string;
    dayRange: string;
    yearRange: string;
    volume: string;
    daily: string;
    weekly: string;
    candles: string;
    line: string;
    o: string;
    h: string;
    l: string;
    c: string;
    v: string;
    change: string;
    weekOf: string;
    unfinished: string;
    asOf: string;
    notFound: string;
    badLimits: string;
    noBars: string;
    loading: string;
  };
  sensor: { offline: string };
  placeholder: { building: string };
  list: { more: string; start: string };
  floorplan: {
    alt: string;
    noReading: string;
    unmatched: string; // {refs}
    sizeMismatch: string; // {file}
    loadFailed: string; // {file}
  };
}

// The only list of catalogs. Adding a locale is one file plus one entry.
export const catalogs: readonly Catalog[] = [en, zhCN];

// catalogFor returns the catalog for a locale, falling back to English.
export function catalogFor(locale: string | undefined): Catalog {
  return catalogs.find((c) => c.locale === locale) ?? en;
}

// nextLocale is the language after this one in the list of catalogs.
export function nextLocale(locale: string): string {
  const i = catalogs.findIndex((c) => c.locale === locale);
  return catalogs[(i + 1) % catalogs.length]?.locale ?? en.locale;
}

// fill replaces each {name} in template with params[name].
export function fill(template: string, params: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}
