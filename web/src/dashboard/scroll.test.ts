import { expect, it } from "vitest";
import { readingAt } from "./scroll";

it("reads the first card still on the screen and how far it is scrolled", () => {
  const cards = [
    { top: -800, bottom: -4 },
    { top: 8, bottom: 400 },
    { top: 412, bottom: 804 },
  ];
  expect(readingAt(cards)).toEqual({ card: 1, offset: -8 });
  expect(readingAt(cards.map((c) => ({ top: c.top - 100, bottom: c.bottom - 100 })))).toEqual({
    card: 1,
    offset: 92,
  });
  expect(readingAt([])).toBeNull();
});
