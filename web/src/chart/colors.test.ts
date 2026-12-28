import { expect, it } from "vitest";
import { isScale, warmthOf } from "./colors";

const colors = [
  { at: 0, color: "#0000ff" },
  { at: 10, color: "#00ff00" },
  { at: 30, color: "#ff0000" },
];

it("blends between two colours, and keeps the first and last beyond them", () => {
  const of = (t: number) => warmthOf(t, colors);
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

it("is a scale when its stops rise and have colours", () => {
  expect([isScale(colors), isScale(colors.slice(0, 1))]).toEqual([true, true]);
  const wrong = [undefined, {}, [], [null], [...colors].reverse(), [{ at: 0, color: "blue" }]];
  expect(wrong.map(isScale)).toEqual(wrong.map(() => false));
});
