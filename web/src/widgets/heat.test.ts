import { describe, expect, it } from "vitest";
import {
  cellsOf,
  heatOf,
  line,
  open,
  outsideOf,
  paint,
  wall,
  warmthOf,
  wrongSetting,
} from "./heat";

const settings = {
  reach: 0.3,
  wall_shade: 100,
  line_shade: 150,
  colors: [
    { at: 0, color: "#0000ff" },
    { at: 10, color: "#00ff00" },
    { at: 30, color: "#ff0000" },
  ],
};

// A home drawn in text: # a wall, + a thin line such as a door, . floor or the outside.
const plan = [
  "...............",
  ".#############.",
  ".#.....#.....#.",
  ".#.....#.....#.",
  ".#.....+.....#.",
  ".#.....#.....#.",
  ".#############.",
  "...............",
];
const shades: Record<string, number> = { "#": 0, "+": 130, ".": 255 };

function pixels(rows: string[]) {
  const data = rows.flatMap((r) => [...r].flatMap((c) => [...Array(3).fill(shades[c]), 255]));
  return { width: rows[0]?.length ?? 0, height: rows.length, data };
}
const cells = cellsOf(pixels(plan), settings);
const at = (x: number, y: number) => y * cells.width + x;
// The middle of a cell, as a layout gives it.
const point = (x: number, y: number, value: number) => ({
  x: (x + 0.5) / cells.width,
  y: (y + 0.5) / cells.height,
  value,
});

describe("cells", () => {
  it("tells walls from lines and floor, and what is transparent from what is black", () => {
    expect([at(1, 1), at(7, 4), at(3, 3)].map((i) => cells.kind[i])).toEqual([wall, line, open]);
    expect([...cellsOf({ width: 1, height: 1, data: [0, 0, 0, 0] }, settings).kind]).toEqual([
      open,
    ]);
  });

  it("takes several pixels of a large image into one", () => {
    const data = new Uint8ClampedArray(512 * 4 * 4).fill(255);
    // A line one pixel wide does not make a wall.
    for (let y = 0; y < 4; y++) data.set([0, 0, 0, 255], (y * 512 + 10) * 4);
    const large = cellsOf({ width: 512, height: 4, data }, settings);
    expect([large.width, large.height, large.kind[5], large.kind[6]]).toEqual([256, 2, line, open]);
  });

  it("finds the outside, which no line lets in", () => {
    const outside = outsideOf(cells);
    expect([at(0, 0), at(3, 3), at(10, 3)].map((i) => outside[i])).toEqual([1, 0, 0]);
  });
});

describe("heat", () => {
  it("is stopped by walls, goes through doors and stays in the home", () => {
    const home = { ...cells, width: 15 };
    const { strength } = heatOf(home, [point(5, 4, 25)], settings.reach);
    const shut = plan.map((r) => r.replace("+", "#"));
    const closed = heatOf(
      cellsOf(pixels(shut), settings),
      [point(5, 4, 25)],
      settings.reach,
    ).strength;
    expect(strength[at(5, 4)]).toBe(1);
    expect(strength[at(4, 4)]).toBeLessThan(1);
    expect(strength[at(8, 4)]).toBeGreaterThan(0);
    expect(closed[at(8, 4)]).toBe(0);
    expect([at(5, 0), at(1, 1)].map((i) => strength[i])).toEqual([0, 0]);
  });

  it("is nearest to what the nearest thermometer reads", () => {
    const { value } = heatOf(cells, [point(3, 3, 30), point(6, 3, 20)], settings.reach);
    const [left = 0, right = 0] = [value[at(3, 3)], value[at(6, 3)]];
    expect(left).toBeGreaterThan(right);
    expect(left).toBeLessThan(30);
  });

  it("starts beside a wall that a thermometer is drawn on, and nowhere without one", () => {
    expect(Math.max(...heatOf(cells, [point(3, 1, 25)], settings.reach).strength)).toBe(1);
    expect(Math.max(...heatOf(cells, [], settings.reach).strength)).toBe(0);
    // A plan whose outline is open has no inside to colour.
    const gap = plan.map((r, y) => (y === 1 ? ".##.######.###." : r));
    expect(
      Math.max(
        ...heatOf(cellsOf(pixels(gap), settings), [point(3, 3, 25)], settings.reach).strength,
      ),
    ).toBe(0);
  });

  it("is painted on the floor and up to the walls, not on the outside", () => {
    const image = paint(cells, [point(3, 3, 25)], settings);
    const alpha = (x: number, y: number) => image[at(x, y) * 4 + 3];
    expect(alpha(3, 3)).toBe(180);
    expect([alpha(0, 3), alpha(1, 3)]).toEqual([0, 0]);
    expect(alpha(7, 3)).toBeGreaterThan(0);
    expect([...image.slice(at(3, 3) * 4, at(3, 3) * 4 + 3)]).toEqual(warmthOf(25, settings.colors));
  });
});

it("blends between two colours, and keeps the first and last beyond them", () => {
  const of = (t: number) => warmthOf(t, settings.colors);
  expect([of(-5), of(0), of(5), of(20), of(30), of(99)]).toEqual([
    [0, 0, 255],
    [0, 0, 255],
    [0, 128, 128],
    [128, 128, 0],
    [255, 0, 0],
    [255, 0, 0],
  ]);
  expect(warmthOf(5, [{ at: 9, color: "#102030" }])).toEqual([16, 32, 48]);
});

it("reaches as far as it is told", () => {
  const count = (reach: number) =>
    heatOf(cells, [point(3, 3, 25)], reach).strength.filter((s) => s > 0).length;
  expect(count(0.1)).toBeLessThan(count(0.4));
});

it("names the setting that is missing or wrong", () => {
  expect(wrongSetting(settings)).toBeNull();
  const wrong = [
    { reach: undefined },
    { wall_shade: 300 },
    { line_shade: "150" },
    { colors: [] },
    { colors: [settings.colors[1], settings.colors[0]] },
    { colors: [{ at: 1, color: "red" }] },
    { other: 1 },
  ].map((change) => wrongSetting({ ...settings, ...change }));
  expect(wrong).toEqual([
    "reach",
    "wall_shade",
    "line_shade",
    "colors",
    "colors",
    "colors",
    "other",
  ]);
  expect([null, true, "x"].map(wrongSetting)).toEqual(["reach", "reach", "reach"]);
});

it("spreads as a circle in an open room", () => {
  const room = Array.from({ length: 81 }, (_, y) =>
    y === 0 || y === 80 ? "#".repeat(81) : `#${".".repeat(79)}#`,
  );
  const wide = cellsOf(pixels(room), settings);
  const { strength } = heatOf(
    wide,
    [{ x: 40.5 / wide.width, y: 40.5 / wide.height, value: 20 }],
    0.45,
  );
  const of = (dx: number, dy: number) => strength[(40 + dy) * wide.width + 40 + dx] ?? 0;
  // Points 20 cells away or nearly, in four directions.
  const around = [of(20, 0), of(14, 14), of(18, 9), of(-9, -18)];
  expect(Math.max(...around) - Math.min(...around)).toBeLessThan(0.05);
});
