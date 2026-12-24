import { expect, it } from "vitest";
import { at, domain, resample, segments, smoothPath } from "./scale";

it("spans known points and extra values", () => {
  expect(
    domain(
      [
        [
          [0, 1],
          [10, null],
          [20, 3],
        ],
      ],
      [5],
    ),
  ).toEqual({ x: [0, 20], y: [1, 5] });
  expect(
    domain([
      [
        [0, 1],
        [10, null],
      ],
    ]),
  ).toBeNull();
});

it("places values and centres a flat range", () => {
  expect(at(5, [0, 10])).toBe(50);
  expect(at(10, [0, 10])).toBe(100);
  expect(at(3, [3, 3])).toBe(50);
});

it("splits at gaps and drops single points", () => {
  expect(
    segments([
      [0, 1],
      [1, 2],
      [2, null],
      [3, 4],
      [4, null],
      [5, 6],
      [6, 7],
    ]),
  ).toEqual([
    [
      [0, 1],
      [1, 2],
    ],
    [
      [5, 6],
      [6, 7],
    ],
  ]);
});

it("resamples a long run into equal time slices, keeping its ends", () => {
  const run = Array.from({ length: 101 }, (_, i) => [i, i % 2 ? 10 : 0] as const);
  const r = resample(run, 12);
  expect(r).toHaveLength(12);
  expect([r[0], r.at(-1)]).toEqual([run[0], run[100]]);
  expect(r.slice(1, -1).every(([, y]) => y > 3 && y < 7)).toBe(true);
  expect(resample(run.slice(0, 5), 12)).toHaveLength(5);
});

it("draws a run through its midpoints and ends on its last point", () => {
  expect(
    smoothPath([
      [0, 0],
      [10, 10],
      [20, 0],
    ]),
  ).toBe("M0.00,0.00 Q10.00,10.00 15.00,5.00 L20.00,0.00");
});

it("a given x range is kept, and one point is enough for it", () => {
  expect(domain([[[5, 2]]], [1], [0, 10])).toEqual({ x: [0, 10], y: [1, 2] });
  expect(domain([[[5, null]]], [1], [0, 10])).toBeNull();
});
