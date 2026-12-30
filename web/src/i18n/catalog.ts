import type { Translations } from "../config/types";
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
  // names is the deployment's table for this language, by the text as it is
  // written in the data or the configuration. Read it through nameOf.
  names?: Readonly<Record<string, string>>;
  locale: string;
  language: string; // the language, named in itself
  connecting: string;
  reconnecting: string;
  disconnected: string;
  noWidgets: string;
  unknownWidget: string; // {type}
  wrongSize: string; // {type} {size} {sizes}
  missingBinding: string; // {name}
  configError: string; // {message}
  // {name} {min} {max}
  option: {
    integerRange: string;
    string: string;
    strings: string;
    boolean: string;
    unknown: string;
    wrong: string;
  };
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
    offMark: string; // beside a day's number, where one letter fits
    workdayMark: string;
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
    ways: { up: string; down: string }; // the mark of a change
    noPrice: string; // the mark on a row whose price is unknown
    flip: string;
    flipMark: string;
    asPercent: string;
    asAmount: string;
    pctMark: string;
    amountMark: string;
  };
  market: { allMarkets: string; all: string };
  units: Readonly<Record<string, string>>; // by unit of homedash.sensor, where it is not written as it is
  sensor: { offline: string };
  server: {
    quantities: Readonly<Record<string, string>>; // by quantity of homedash.sensor
    details: string; // {name}
    off: string; // it is switched off
    silent: string; // its system does not answer, though it has power
    trouble: string; // {name}
    well: string; // nothing is wrong with any
    unknown: string; // whether anything is
    unclear: string; // {name}
    troubled: string; // {n} machines
    online: string; // {n} machines
    passed: string; // {n} checks
    past: string; // the columns show how it was
    now: string; // or only how it is
  };
  placeholder: { building: string };
  list: { more: string; start: string };
  // trouble and fine are of what is a trouble when it is on.
  state: { on: string; off: string; unknown: string; trouble: string; fine: string };
  past: {
    show: string;
    close: string;
    none: string;
    failed: string;
    highest: string;
    lowest: string;
  };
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

// matchLocale picks from locales the one wanted, else one of the same language,
// so that zh-Hans finds zh-CN and en-AU finds en.
export function matchLocale(
  locales: readonly string[],
  wanted: string | undefined,
): string | undefined {
  const language = (l: string | undefined) => l?.toLowerCase().split("-")[0];
  return (
    locales.find((l) => l.toLowerCase() === wanted?.toLowerCase()) ??
    locales.find((l) => language(l) === language(wanted))
  );
}

// catalogFor returns the catalog for a locale with the deployment's names in that
// language, falling back to English.
export function catalogFor(locale: string | undefined, translations: Translations = {}): Catalog {
  const found = matchLocale(
    catalogs.map((c) => c.locale),
    locale,
  );
  const text = catalogs.find((c) => c.locale === found) ?? en;
  const names = translations[matchLocale(Object.keys(translations), text.locale) ?? ""];
  return names ? { ...text, names } : text;
}

// lookup is a table's entry for a key that comes from data.
export const lookup = (
  table: Readonly<Record<string, string>> | undefined,
  key: string,
): string | undefined => (table && Object.hasOwn(table, key) ? table[key] : undefined);

// nameOf is a name from the data or the configuration in the page's language: the
// deployment's word for it, or the name as it is.
// ponytail: one word for one text; a text that needs two in one language needs a context.
export const nameOf = (name: string, { names }: Catalog): string => lookup(names, name) ?? name;

// fill replaces each {name} in template with params[name].
export function fill(template: string, params: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}
