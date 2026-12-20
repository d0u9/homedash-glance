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

test("an instrument with nothing known still has a card that opens it", () => {
  const html = renderToStaticMarkup(
    <MarketsPage
      sources={{ q: { sample: { data: { items: [blank] }, received_at: "" }, error: null } }}
      contracts={{ q: "homedash.quote", w: "homedash.weather" }}
      now={0}
      text={en}
      swaps={{ has: () => false, toggle: () => {} }}
      onLocale={() => {}}
    />,
  );
  expect(html).toContain('href="#/markets/aaa"');
  expect(html).not.toMatch(/NaN|null|undefined/);
});

test("the band marks the price within its low and high", () => {
  expect(bandPosition(15, 10, 20)).toBe(50);
  expect(bandPosition(25, 10, 20)).toBe(100);
  expect(bandPosition(10, 10, 10)).toBeNull();
  expect(bandPosition(null, 10, 20)).toBeNull();
});
