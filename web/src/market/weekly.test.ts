import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Bar } from "../kinds/bars";
import { weeklyBars } from "./weekly";

type Row = [string, ...(number | null)[]];
const vectors: { cases: { name: string; days: Row[]; weeks: Row[] }[] } = JSON.parse(
  readFileSync(new URL("../../../testdata/weekly/vectors.json", import.meta.url), "utf8"),
);
const bar = ([id, open, high, low, close, volume]: Row) =>
  ({ id, open, high, low, close, volume }) as Bar;

it.each(vectors.cases)("$name", ({ days, weeks }) => {
  expect(weeklyBars(days.map(bar))).toEqual(weeks.map(bar));
});
