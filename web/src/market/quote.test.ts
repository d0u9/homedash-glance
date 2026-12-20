import { expect, test } from "vitest";
import type { Instrument } from "../kinds/quote";
import { groupOf, invertBars, listInstruments } from "./quote";

test("of several quotes of one instrument the latest wins", () => {
  const ins = (id: string, as_of: string | null, price: number) =>
    ({ id, as_of, price }) as unknown as Instrument;
  const lists = [
    { items: [ins("aaa", null, 1), ins("bbb", "2030-01-01T00:00:00Z", 2)] },
    { items: [ins("aaa", "2030-01-02T00:00:00Z", 3)] },
    { items: [ins("aaa", "2030-01-01T00:00:00Z", 4)] },
  ];
  const got = listInstruments(lists);
  expect(got.map((x) => [x.ins.id, x.ins.price])).toEqual([
    ["aaa", 3],
    ["bbb", 2],
  ]);
  expect(got[0]?.list).toBe(lists[1]);
});

test("a swapped bar's high is the inverse of its low", () => {
  const bar = { id: "2030-01-02", open: null, high: 4, low: 2, close: 2.5, volume: null };
  expect(invertBars([bar])).toEqual([{ ...bar, high: 0.5, low: 0.25, close: 0.4 }]);
});

test.each([
  ["index", "stocks"],
  ["currency", "rates"],
  ["bond", "others"],
] as const)("%s belongs to %s", (category, group) => {
  expect(groupOf({ category } as Instrument)).toBe(group);
});
