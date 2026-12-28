import { afterEach, expect, it, vi } from "vitest";
import manifest from "../../../contracts/plugin/valid/clock.json";
import { en } from "../i18n/en";
import { bootstrap, entryURL, register } from "../plugins/loader";
import { builtins } from "./registry";

const origin = "https://dash.example.test";
const entry = { ...manifest, entry: "/plugins/example-clock/index.js", locales: [] };
const widget = {
  type: "clock",
  inputs: { data: "example-clock.tick" },
  sizes: ["small"],
  render: () => ({ ok: true, value: "tick" }),
};
const moduleValue = { ...manifest, widgets: [widget] };

afterEach(() => vi.unstubAllGlobals());

it("has unique widget types and independent registries", () => {
  const a = builtins();
  expect(
    a.get("metric")?.render(
      { precision: "two" },
      {},
      {
        now: 0,
        text: en,
        size: "small",
        detail: () => ({ status: "loading" }),
        detailOf: () => undefined,
      },
    ).ok,
  ).toBe(false);
  a.clear();
  expect(builtins().has("metric")).toBe(true);
});

it("rejects duplicate namespaces", async () => {
  await expect(register([entry, entry], origin, async () => moduleValue)).rejects.toThrow(entry.id);
});
it("does not import foreign URLs", async () => {
  let count = 0;
  const load = async () => {
    count++;
    return moduleValue;
  };
  for (const path of [
    "https://other.example.test/index.js",
    "//other.example.test",
    "/plugins/../index.js",
    "/plugins/other/index.js",
    "data:,x",
  ]) {
    const bad = { ...entry, entry: path };
    expect(() => entryURL(bad, origin)).toThrow();
    await register([bad], origin, load);
  }
  expect(count).toBe(0);
});
it("isolates import, version, identity, namespace and widget list failures", async () => {
  for (const value of [
    null,
    { ...moduleValue, id: "different" },
    { ...moduleValue, widgets: [] },
    { ...moduleValue, widgets: [widget, widget] },
    { ...moduleValue, widgets: [{ ...widget, inputs: { x: "other.foo" } }] },
  ]) {
    const plugins = await register([entry], origin, async () => {
      if (!value) throw Error();
      return value;
    });
    expect(
      plugins.widgets.get("example-clock.clock")?.render(
        {},
        {},
        {
          now: 0,
          text: en,
          size: "small",
          detail: () => ({ status: "loading" }),
          detailOf: () => undefined,
        },
      ),
    ).toEqual({ ok: false, error: en.widgetFailed });
    expect(plugins.widgets.has("metric")).toBe(true);
  }
});
it("merges locales by namespace and selects the client language", async () => {
  const plugins = await register(
    [{ ...entry, locales: ["en", "zh-CN"] }],
    origin,
    async () => moduleValue,
    async (url) => ({ label: url.endsWith("en.json") ? "Time" : "时间" }),
  );
  expect(plugins.catalog("zh-CN").plugins?.[entry.id]?.label).toBe("时间");
  expect(plugins.catalog("zh-Hans").plugins?.[entry.id]?.label).toBe("时间");
  expect(plugins.catalog().plugins?.[entry.id]?.label).toBe("Time");
  expect(plugins.widgets.has("example-clock.clock")).toBe(true);
});

it("names both versions when the module differs from its declaration", async () => {
  const plugins = await register([entry], origin, async () => ({ ...moduleValue, api_version: 2 }));
  expect(
    plugins.widgets.get("example-clock.clock")?.render(
      {},
      {},
      {
        now: 0,
        text: en,
        size: "small",
        detail: () => ({ status: "loading" }),
        detailOf: () => undefined,
      },
    ),
  ).toEqual({
    ok: false,
    error: "Plugin API 2 does not match host API 1.",
  });
});

it.each([
  ["no plugins", () => Response.json([]), false],
  ["an error status", () => new Response("", { status: 500 }), true],
  ["something else than a list", () => Response.json({}), true],
  ["no answer", () => Promise.reject(new Error("offline")), true],
])("tells a plugin list that failed from an empty one: %s", async (_, answer, failed) => {
  vi.stubGlobal("location", { origin });
  vi.stubGlobal("fetch", async () => answer());
  const plugins = await bootstrap();
  expect(plugins.listFailed).toBe(failed);
  expect(plugins.widgets.has("metric")).toBe(true);
});
