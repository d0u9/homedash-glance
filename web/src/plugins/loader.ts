// homedash.plugin v1. The server validated each manifest against the
// contract and lists only loaded plugins; this checks what only the browser
// can see, the module itself, before publishing its widgets.
import schema from "../../../contracts/plugin/schema.json";
import type { Translations } from "../config/types";
import { isWidgetSize, widgetSizes } from "../dashboard/page";
import { type Catalog, catalogFor, fill, matchLocale } from "../i18n/catalog";
import { builtins, type WidgetRegistry } from "../widgets/registry";
import type { RegisteredWidget } from "../widgets/types";

interface Manifest {
  id: string;
  version: string;
  api_version: number;
  kinds: string[];
  widgets: string[];
}
export interface Entry extends Manifest {
  entry: string;
  locales: string[];
}
const idPattern = new RegExp(schema.$defs.id.pattern);
const reserved = schema["x-reserved-namespace"];
const builtinKind = new RegExp(`^${reserved}\\.[a-z0-9-]+$`);
const identifier = (v: unknown): v is string => typeof v === "string" && idPattern.test(v);

type Locales = Map<string, Readonly<Record<string, string>>>;
export interface Bootstrap {
  widgets: WidgetRegistry;
  catalog: (locale?: string, translations?: Translations) => Catalog;
  listFailed: boolean; // the deployment's plugins are unknown, not absent
}

function catalog(locales: Map<string, Locales>, locale?: string, names?: Translations): Catalog {
  const text = catalogFor(locale, names);
  const plugins = Object.fromEntries(
    Array.from(locales, ([id, translations]) => [
      id,
      {
        ...translations.get("en"),
        ...translations.get(matchLocale([...translations.keys()], locale ?? text.locale) ?? ""),
      },
    ]),
  );
  return { ...text, plugins };
}

export function entryURL(entry: Entry, origin: string) {
  const expected = `/plugins/${entry.id}/index.js`;
  if (!identifier(entry.id) || entry.entry !== expected) throw Error("invalid entry");
  const url = new URL(entry.entry, origin);
  if (url.origin !== origin || url.pathname !== expected) throw Error("invalid origin");
  return url.href;
}

class APIError extends Error {
  constructor(readonly received: number) {
    super("api_version");
  }
}

function verifyModule(entry: Entry, raw: unknown): RegisteredWidget[] {
  const mod = raw as { id: string; api_version: number; widgets: RegisteredWidget[] };
  if (mod && Number.isInteger(mod.api_version) && mod.api_version !== entry.api_version)
    throw new APIError(mod.api_version);
  if (
    !mod ||
    mod.id !== entry.id ||
    mod.api_version !== entry.api_version ||
    !Array.isArray(mod.widgets)
  )
    throw Error("module");
  const remaining = new Set(entry.widgets);
  const allowed = new Set(entry.kinds.map((k) => `${entry.id}.${k}`));
  const defs = mod.widgets.map((w) => {
    if (
      !remaining.delete(w.type) ||
      typeof w.render !== "function" ||
      !w.inputs ||
      typeof w.inputs !== "object" ||
      Array.isArray(w.inputs) ||
      !Array.isArray(w.sizes) ||
      w.sizes.length === 0 ||
      !w.sizes.every(isWidgetSize) ||
      (w.optional !== undefined &&
        (!Array.isArray(w.optional) ||
          !w.optional.every((n) => typeof n === "string" && n in w.inputs)))
    )
      throw Error("widget");
    for (const k of Object.values(w.inputs)) {
      if (k !== null && (typeof k !== "string" || (!allowed.has(k) && !builtinKind.test(k))))
        throw Error("kind");
    }
    return {
      type: `${entry.id}.${w.type}`,
      inputs: { ...w.inputs },
      sizes: [...w.sizes],
      optional: [...(w.optional ?? [])],
      render: w.render,
    };
  });
  if (remaining.size) throw Error("missing widget");
  return defs;
}

async function json(url: string) {
  const response = await fetch(url, { redirect: "error", mode: "same-origin" });
  if (!response.ok) throw Error("plugin data");
  return response.json();
}

async function translations(entry: Entry, base: string, read: typeof json) {
  const result: Locales = new Map();
  for (const locale of entry.locales) {
    const dict = await read(new URL(`locales/${locale}.json`, base).href);
    if (
      !dict ||
      typeof dict !== "object" ||
      Array.isArray(dict) ||
      Object.values(dict).some((v) => typeof v !== "string")
    )
      throw Error("catalog");
    result.set(locale, dict);
  }
  return result;
}

export async function register(
  entries: Entry[],
  origin: string,
  load = (url: string): Promise<unknown> => import(/* @vite-ignore */ url).then((m) => m.default),
  read = json,
): Promise<Bootstrap> {
  const widgets = builtins();
  const locales = new Map<string, Locales>();
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.id) || entry.id === reserved) throw Error(`duplicate plugin ${entry.id}`);
    seen.add(entry.id);
    try {
      const url = entryURL(entry, origin);
      const defs = verifyModule(entry, await load(url));
      const text = await translations(entry, url, read);
      if (defs.some((w) => widgets.has(w.type))) throw Error("duplicate widget");
      locales.set(entry.id, text);
      for (const def of defs) widgets.set(def.type, def);
    } catch (err) {
      for (const name of entry.widgets) {
        const type = `${entry.id}.${name}`;
        widgets.set(type, {
          type,
          inputs: {},
          sizes: widgetSizes,
          optional: [],
          render: (_, __, { text }) => ({
            ok: false,
            error:
              err instanceof APIError
                ? fill(text.pluginVersion, { plugin: err.received, host: entry.api_version })
                : text.widgetFailed,
          }),
        });
      }
    }
  }
  return {
    widgets,
    catalog: (locale, names) => catalog(locales, locale, names),
    listFailed: false,
  };
}

// bootstrap loads the deployment's plugins. Plugins are ES modules that
// share the host's React through an import map; the legacy page for old
// TVs has neither and runs built-in widgets only.
export async function bootstrap(): Promise<Bootstrap> {
  if (import.meta.env.MODE === "legacy") return register([], location.origin);
  const entries: unknown = await json("/api/v1/plugins").catch(() => null);
  if (Array.isArray(entries)) return register(entries, location.origin);
  // Built-in widgets still work; the page says why the others are missing.
  return { ...(await register([], location.origin)), listFailed: true };
}
