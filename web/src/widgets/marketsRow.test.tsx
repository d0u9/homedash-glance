import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import sample from "../../../contracts/quote/valid/watchlist.json";
import { catalogFor } from "../i18n/catalog";
import { markets } from "./markets";

const context = {
  now: 0,
  text: catalogFor("en"),
  size: "large" as const,
  detail: () => ({ status: "loading" as const }),
  detailOf: () => undefined,
};

// changes renders a row for each price against a close of 100, and gives its change's class and mark.
function changes(prices: number[]) {
  const items = prices.map((price, i) => ({
    ...sample.items[0],
    id: `row-${i}`,
    price,
    previous_close: 100,
  }));
  const input = { hasValue: true, value: { items }, freshness: "fresh" };
  const made = markets.render({}, { data: input as never }, context);
  if (!made.ok) return made.error;
  const html = renderToStaticMarkup(<>{made.value}</>);
  return [...html.matchAll(/class="(chg[^"-]*)">(?:<svg[^>]*aria-label="(\w+)")?/g)].map((m) => [
    m[1],
    m[2],
  ]);
}

it("gives a rise and a fall a colour and a mark, and what is written as no change neither", () => {
  expect(changes([100.2, 98.9, 100, 100.004])).toEqual([
    ["chg up", "up"],
    ["chg down", "down"],
    ["chg", undefined],
    ["chg", undefined],
  ]);
});

it("puts whether a market is open, or the swap button, before the name", () => {
  const session = { start: "1969-12-31T23:00:00Z", end: "1970-01-01T01:00:00Z" };
  const pair = { base: "AUD", quote: "USD" };
  const items = [
    { ...sample.items[0], id: "open", pair: null, session },
    { ...sample.items[0], id: "closed", pair: null, session: null },
    { ...sample.items[0], id: "pair", pair },
    { ...sample.items[0], id: "unknown", price: null },
  ];
  const input = { hasValue: true, value: { items }, freshness: "fresh" };
  const made = markets.render({ pairs: true }, { data: input as never }, context);
  const html = made.ok ? renderToStaticMarkup(<>{made.value}</>) : made.error;
  const leads = [...html.matchAll(/mk-lead">.*?aria-label="([^"]*)".*?class="mk-name/g)];
  expect(leads.map((m) => m[1])).toEqual(["trading", "closed", "Swap the pair", "No price"]);
});

it("gives the line the colour of the change, and none without one", () => {
  const items = [101, 99, 100, 50].map((price, i) => ({
    ...sample.items[0],
    id: `row-${i}`,
    price,
    previous_close: i === 3 ? null : 100,
  }));
  const input = { hasValue: true, value: { items }, freshness: "fresh" };
  const made = markets.render({}, { data: input as never }, context);
  const html = made.ok ? renderToStaticMarkup(<>{made.value}</>) : made.error;
  const lines = [...html.matchAll(/class="chart (spark[^"]*)"/g)].map((m) => m[1]?.trim());
  expect(lines).toEqual(["spark up", "spark down", "spark", "spark"]);
});
