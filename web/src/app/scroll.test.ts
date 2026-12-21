import { expect, it } from "vitest";
import { readingAt, scrollBy } from "./scroll";

const cards = [
  { key: "a", top: -800, bottom: -4 },
  { key: "b", top: 8, bottom: 400 },
  { key: "c", top: 412, bottom: 804 },
];

it("reads the first card still on the screen and how far it is scrolled", () => {
  expect(readingAt(cards)).toEqual({ card: "b", offset: -8 });
  expect(readingAt(cards.map((c) => ({ ...c, top: c.top - 100, bottom: c.bottom - 100 })))).toEqual(
    {
      card: "b",
      offset: 92,
    },
  );
  expect(readingAt([])).toBeNull();
});

it("returns to the card read by its key, wherever it now is", () => {
  const reordered = [
    { key: "c", top: 0, bottom: 392 },
    { key: "a", top: 400, bottom: 792 },
    { key: "b", top: 800, bottom: 1192 },
  ];
  expect(scrollBy(reordered, { card: "b", offset: 20 })).toBe(820);
  expect(scrollBy(reordered, { card: "gone", offset: 20 })).toBeNull();
});
