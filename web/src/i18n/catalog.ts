import { en } from "./en";
import { zhCN } from "./zh-CN";

// Catalog is every piece of text the page shows. Templates hold {name}
// placeholders that fill replaces. Dates and numbers come from Intl in the
// catalog's locale, not from here.
export interface Catalog {
  locale: string;
  connecting: string;
  reconnecting: string;
  disconnected: string;
  noWidgets: string;
  unknownWidget: string; // {type}
  missingBinding: string; // {name}
  configError: string; // {message}
  option: { integerRange: string; string: string }; // {name} {min} {max}
  widgetFailed: string;
  wrongKind: string; // {source} {contract} {kind}
  status: {
    noData: string;
    stale: string;
    missing: string;
    invalid: string;
    acquisition: string;
  };
}

// The only list of catalogs. Adding a locale is one file plus one entry.
export const catalogs: readonly Catalog[] = [en, zhCN];

// catalogFor returns the catalog for a locale, falling back to English.
export function catalogFor(locale: string | undefined): Catalog {
  return catalogs.find((c) => c.locale === locale) ?? en;
}

// fill replaces each {name} in template with params[name].
export function fill(template: string, params: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}
