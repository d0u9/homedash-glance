import { expect, it } from "vitest";
import { en } from "../i18n/en";
import { widgetKinds, widgetRegistry } from "./registry";

it("has unique widget types", () => {
  const types = widgetKinds.map((w) => w.type);
  expect(new Set(types).size).toBe(types.length);
});

it("reports bad options instead of rendering", () => {
  const r = widgetRegistry.get("metric")?.render({ precision: "two" }, {}, { now: 0, text: en });
  expect(r?.ok).toBe(false);
});
