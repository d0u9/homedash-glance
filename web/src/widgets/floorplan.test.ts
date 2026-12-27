import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { catalogFor } from "../i18n/catalog";
import type { HomedashLayout, Marker } from "../kinds/layout";
import type { HomedashSensor } from "../kinds/sensor";
import { heatPoints, markerAt, parseOptions, pins, type Size } from "./floorplan";

interface Vectors {
  cases: {
    image: Size;
    box: Size;
    point: { x: number; y: number };
    at: { left: number; top: number };
  }[];
}

const vectors: Vectors = JSON.parse(
  readFileSync(new URL("../../../contracts/layout/vectors.json", import.meta.url), "utf8"),
);

describe("markerAt follows contracts/layout/vectors.json", () => {
  for (const c of vectors.cases) {
    test(`${c.image.width}x${c.image.height} in ${c.box.width}x${c.box.height} at ${c.point.x},${c.point.y}`, () => {
      const at = markerAt(c.image, c.box, c.point);
      expect(at.left).toBeCloseTo(c.at.left, 3);
      expect(at.top).toBeCloseTo(c.at.top, 3);
    });
  }
});

test("pins match refs, keep refs order and list the missing", () => {
  const m = (id: string, ref: string | null) => ({
    id,
    name: id.toUpperCase(),
    group: null,
    quantity: "temperature",
    unit: "°C",
    value: 20,
    updated_at: null,
    ref,
  });
  const sensors: HomedashSensor = {
    groups: [],
    items: [m("t", "s.t"), m("h", "s.h"), m("n", null)],
  };
  const layout: HomedashLayout = {
    floorplan: { file: "plan.svg", width: 10, height: 10 },
    items: [
      { id: "a", name: null, x: 0, y: 0, refs: ["s.h", "s.gone", "s.t"] },
      { id: "b", name: "Hall", x: 1, y: 1, refs: ["s.gone2"] },
    ],
  };
  const [a, b] = pins(layout, sensors);
  if (!a || !b) throw new Error("two pins expected");
  expect(a.primary?.id).toBe("h");
  expect(a.missing).toEqual(["s.gone"]);
  expect(a.name).toBe("H");
  expect(b.primary).toBeUndefined();
  const [partial] = pins(layout, { groups: [], items: [m("t", "s.t")] });
  if (!partial) throw new Error("missing pin");
  expect(partial.primary).toBeUndefined();
  expect(partial.name).toBe("s.h");
  expect(b.name).toBe("Hall");
  expect(pins(layout, undefined)[0]?.name).toBe("s.h");
});

test("only a marker whose first reading is a temperature warms the plan", () => {
  const m = (ref: string, quantity: string, value: number | null) => ({
    id: ref,
    name: ref,
    group: null,
    quantity,
    unit: quantity === "humidity" ? "%" : "°C",
    value,
    updated_at: null,
    ref,
  });
  const marker = (ref: string): Marker => ({
    id: ref,
    name: null,
    x: 0.25,
    y: 0.5,
    refs: [ref, "damp"],
  });
  const layout: HomedashLayout = {
    floorplan: { file: "plan.svg", width: 10, height: 10 },
    items: ["warm", "damp", "lost", "gone"].map(marker),
  };
  const items = [
    m("warm", "temperature", 21),
    m("damp", "humidity", 50),
    m("lost", "temperature", null),
  ];
  expect(heatPoints(pins(layout, { groups: [], items }))).toEqual([{ x: 0.25, y: 0.5, value: 21 }]);
});

test("without warmth the plan is plain, and a wrong setting is named", () => {
  const text = catalogFor("en");
  expect(parseOptions({}, text)).toEqual({ ok: true, value: {} });
  const warmth = { reach: 1, wall_shade: 1, line_shade: 2, colors: [{ at: 1, color: "#ffffff" }] };
  expect(parseOptions({ warmth }, text)).toEqual({ ok: true, value: { warmth } });
  expect(parseOptions({ warmth: { ...warmth, reach: 0 } }, text)).toEqual({
    ok: false,
    error: "options.warmth.reach is missing or wrong",
  });
  expect(parseOptions({ heat: 1 }, text).ok).toBe(false);
});

test("a marker may name something on or off, and only what nothing carries is missing", () => {
  const layout: HomedashLayout = {
    floorplan: { file: "plan.svg", width: 10, height: 10 },
    items: [
      { id: "a", name: null, x: 0, y: 0, refs: ["switch.fan", "gone"] },
      { id: "b", name: null, x: 0, y: 0, refs: ["warm", "switch.lamp"] },
    ],
  };
  const state = (ref: string) => ({
    id: ref.replace(".", "-"),
    name: ref,
    group: null,
    what: "switch",
    on: true,
    updated_at: null,
    ref,
  });
  const warm = {
    id: "warm",
    name: "Warm",
    group: null,
    quantity: "temperature",
    unit: "°C",
    value: 20,
    updated_at: null,
    ref: "warm",
  };
  const [a, b] = pins(
    layout,
    { groups: [], items: [warm] },
    { groups: [], items: [state("switch.fan"), state("switch.lamp")] },
  );
  expect([a?.state?.id, a?.primary, a?.name, a?.missing]).toEqual([
    "switch-fan",
    undefined,
    "switch.fan",
    ["gone"],
  ]);
  expect([b?.state, b?.primary?.id, b?.missing]).toEqual([undefined, "warm", []]);
  expect(heatPoints(a && b ? [a, b] : [])).toHaveLength(1);
});
