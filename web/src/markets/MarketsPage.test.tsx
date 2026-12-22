import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { en } from "../i18n/en";
import { bandPosition, MarketsPage } from "./MarketsPage";

const blank = {
  id: "aaa",
  name: "AAA Index",
  category: "stock",
  symbol: "AAA",
  pair: null,
  currency: null,
  timezone: "UTC",
  price: null,
  previous_close: null,
  day_open: null,
  day_high: null,
  day_low: null,
  day_volume: null,
  high_52w: null,
  low_52w: null,
  as_of: null,
  session: null,
  spark: { points: [] },
  week: { points: [] },
};

const page = (items: object[], phone: boolean) =>
  renderToStaticMarkup(
    <MarketsPage
      phone={phone}
      place={{ current: null }}
      sources={{ q: { sample: { data: { items }, received_at: "" }, error: null } }}
      contracts={{ q: "homedash.quote", w: "homedash.weather" }}
      now={0}
      text={en}
      swaps={{ has: () => false, toggle: () => {} }}
      onLocale={() => {}}
    />,
  );

test("an instrument with nothing known still has a card that opens it", () => {
  for (const phone of [false, true]) {
    const html = page([blank], phone);
    expect(html).toContain('href="#/markets/aaa"');
    expect(html).not.toMatch(/NaN|null|undefined/);
  }
});

test("a phone lists the rates first, and marks a row by its market or its swap", () => {
  const pair = {
    id: "aud",
    name: "Rate",
    category: "currency",
    pair: { base: "AUD", quote: "CNY" },
  };
  const items = [blank, { ...blank, ...pair }];
  const ids = (html: string) => Array.from(html.matchAll(/#\/markets\/(\w+)/g), (m) => m[1]);
  expect(ids(page(items, false))).toEqual(["aaa", "aud"]);
  expect(ids(page(items, true))).toEqual(["aud", "aaa"]);
  expect(page(items, true).match(/mk-state/g)).toHaveLength(1);
  expect(page(items, true).match(/class="swap"/g)).toHaveLength(1);
  expect(page(items, false)).not.toContain("mk-state");
});

test("the band marks the price within its low and high", () => {
  expect(bandPosition(15, 10, 20)).toBe(50);
  expect(bandPosition(25, 10, 20)).toBe(100);
  expect(bandPosition(10, 10, 10)).toBeNull();
  expect(bandPosition(null, 10, 20)).toBeNull();
});

test("a card's line fills its session, and stays in the card when the session is the next one", () => {
  const spark = {
    points: [
      ["2026-01-05T01:00:00Z", 1],
      ["2026-01-05T02:00:00Z", 2],
      ["2026-01-05T03:00:00Z", 3],
    ],
  };
  const xs = (day: string) => {
    const session = { start: `${day}T01:00:00Z`, end: `${day}T05:00:00Z` };
    const d = page([{ ...blank, session, spark }], false).match(/<path d="([^"]+)"/)?.[1] ?? "";
    return Array.from(d.matchAll(/[ML]([-\d.]+),/g), (m) => Number(m[1]));
  };
  expect(xs("2026-01-05")).toEqual([0, 25, 50]);
  expect(xs("2026-01-06")).toEqual([0, 50, 100]);
});

test("a phone's small line is smooth, a card's has every point", () => {
  const points = Array.from({ length: 100 }, (_, i) => [
    new Date(Date.UTC(2026, 0, 5, 0, i)).toISOString(),
    i % 2,
  ]);
  const path = (phone: boolean) =>
    page([{ ...blank, spark: { points } }], phone).match(/<path d="([^"]+)"/)?.[1] ?? "";
  expect(path(false).match(/[ML]/g)).toHaveLength(100);
  expect(path(true).match(/[MLQ]/g)).toHaveLength(24);
});
