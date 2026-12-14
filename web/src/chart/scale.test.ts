import { expect, it } from "vitest";
import { at, domain, segments } from "./scale";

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
