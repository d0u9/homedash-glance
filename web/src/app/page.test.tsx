import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DetailStore } from "../data/details";
import type { PublicConfig } from "../data/protocol";
import { Store } from "../data/store";
import { register } from "../plugins/loader";
import { App } from "./App";

// A page rendered to text has no store to listen to: it reads each one once.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
}));

const kept = new Map<string, string>();

beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null });
  vi.stubGlobal("navigator", { language: "en-AU" });
  vi.stubGlobal("location", { pathname: "/" });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// page is the whole page once a snapshot with these client settings has come.
async function page(client: Partial<NonNullable<PublicConfig["client"]>>): Promise<string> {
  const store = new Store();
  const at = "2026-01-05T03:00:00Z";
  store.applySnapshot(
    {
      revision: 1,
      server_time: at,
      build_id: "x",
      heartbeat: 15,
      sources: {},
      config: {
        client: { hidden_disconnect: 300, ...client },
        dashboard: {
          idle_return: 0,
          pages: [{ widgets: [{ type: "placeholder", title: "Hse", size: "large" }] }],
        },
      },
    },
    Date.parse(at),
  );
  const details = new DetailStore(
    () => Promise.reject(new Error("no server")),
    () => 0,
    () => 0,
  );
  const plugins = await register([], "https://dash.example.test");
  return renderToStaticMarkup(<App store={store} details={details} plugins={plugins} />);
}

const translations = { en: { Hse: "House" }, "zh-CN": { Hse: "Dwelling" } };

test("the configured table reaches the cards, in the browser's language when none is set", async () => {
  const html = await page({ translations });
  expect(html).toContain('<main lang="en"');
  expect(html).toContain("<h2>House</h2>");
});

test("the configured language wins over the browser's, and the picked one over both", async () => {
  expect(await page({ translations, locale: "zh-CN" })).toContain("<h2>Dwelling</h2>");
  kept.set("homedash.locale", "en");
  expect(await page({ translations, locale: "zh-CN" })).toContain("<h2>House</h2>");
});

test("without a table a title is as it is written", async () => {
  expect(await page({})).toContain("<h2>Hse</h2>");
});
