import { expect, test } from "vitest";
import type { Bar } from "../kinds/bars";
import type { Instrument } from "../kinds/quote";
import { withToday } from "./today";

const bar = (id: string): Bar => ({ id, open: 1, high: 1, low: 1, close: 1, volume: 1 });
const quote = (over: Partial<Instrument>) =>
  ({
    timezone: "America/New_York",
    session: null,
    as_of: "2030-01-04T01:00:00Z", // still the 3rd in New York
    price: 5,
    day_open: 4,
    day_high: 6,
    day_low: 3,
    day_volume: 70,
    ...over,
  }) as Instrument;

test("the day in progress follows the completed bars, dated in the exchange's zone", () => {
  const got = withToday([bar("2030-01-02")], quote({}));
  expect(got.slice(1)).toEqual([
    { id: "2030-01-03", open: 4, high: 6, low: 3, close: 5, volume: 70 },
  ]);
  expect(withToday([], quote({}))).toHaveLength(1);
});

test("nothing is added for a day already there or without a price", () => {
  const days = [bar("2030-01-03")];
  expect(withToday(days, quote({}))).toBe(days);
  const before = [bar("2030-01-02")];
  expect(withToday(before, quote({ price: null }))).toBe(before);
  expect(withToday(before, quote({ as_of: null }))).toBe(before);
});

test("a weekend quote belongs to the session before it", () => {
  const session = { start: "2030-01-04T00:00:00Z", end: "2030-01-04T23:59:00Z" };
  const rate = quote({ timezone: "Europe/London", as_of: "2030-01-06T02:32:00Z", session });
  expect(withToday([bar("2030-01-03")], rate).at(-1)?.id).toBe("2030-01-04");
  const days = [bar("2030-01-04")];
  expect(withToday(days, rate)).toBe(days);
  const early = quote({ timezone: "Europe/London", as_of: "2030-01-03T22:00:00Z", session });
  expect(withToday([bar("2030-01-02")], early).at(-1)?.id).toBe("2030-01-03");
});
