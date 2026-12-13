import { expect, it } from "vitest";
import { widgetKinds, widgetRegistry } from "./registry";

it("has unique widget types", () => {
  const types = widgetKinds.map((w) => w.type);
  expect(new Set(types).size).toBe(types.length);
});

it("reports bad options instead of rendering", () => {
  const r = widgetRegistry.get("metric")?.render({ precision: "two" }, {}, 0);
  expect(r?.ok).toBe(false);
});
