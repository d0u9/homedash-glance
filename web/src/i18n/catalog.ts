import { en } from "./en";
import { zhCN } from "./zh-CN";

// Catalog is every piece of text the page shows. Templates hold {name}
// placeholders that fill replaces.
export interface Catalog {
  locale: string;
  connection: Record<"connecting" | "open" | "closed", string>;
  stream: string; // {revision} {build}
  noSources: string;
  noData: string;
  received: string; // {at}
  freshness: Record<"empty" | "fresh" | "stale", string>;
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
