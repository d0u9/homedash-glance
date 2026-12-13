import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { HomedashLayout } from "../kinds/layout";
import type { HomedashSensor } from "../kinds/sensor";
import { markerAt, pins, type Size } from "./floorplan";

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
  expect(a.secondary.map((r) => r.id)).toEqual(["t"]);
  expect(a.missing).toEqual(["s.gone"]);
  expect(a.name).toBe("H");
  expect(b.primary).toBeUndefined();
  expect(b.secondary).toEqual([]);
  const [partial] = pins(layout, { groups: [], items: [m("t", "s.t")] });
  if (!partial) throw new Error("missing pin");
  expect(partial.primary).toBeUndefined();
  expect(partial.name).toBe("s.h");
  expect(partial.secondary.map((r) => r.id)).toEqual(["t"]);
  expect(b.name).toBe("Hall");
  expect(pins(layout, undefined)[0]?.name).toBe("s.h");
});
