import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { en } from "../i18n/en";
import type { Instrument } from "../kinds/quote";
import { directionOf, formatChange, formatPrice } from "../market/format";
import { invert, pairLabel, sessionSpan } from "../market/quote";
import { rangeCloses, rangeStart } from "../market/range";
import { MarketsSite, markets, series, siteHref } from "./markets";

test("ranges count back from the last bar", () => {
  expect(rangeStart("2030-03-31", "1W")).toBe("2030-03-24");
  expect(rangeStart("2030-03-31", "1M")).toBe("2030-03-03"); // Feb 31 rolls over, as Date does
  expect(rangeStart("2030-03-15", "6M")).toBe("2029-09-15");
  expect(rangeStart("2030-03-15", "YTD")).toBe("2030-01-01");
  expect(rangeStart("2030-03-15", "10Y")).toBe("2020-03-15");
  expect(rangeStart("2030-03-15", "All")).toBeNull();
});

test("rangeCloses keeps known closes from the start on", () => {
  const bar = (id: string, close: number | null) => ({
    id,
    open: close,
    high: close,
    low: close,
    close,
    volume: null,
  });
  const bars = {
    items: [bar("2029-12-31", 1), bar("2030-01-02", null), bar("2030-01-03", 3)],
  };
  expect(rangeCloses(bars, "YTD")).toEqual([[Date.parse("2030-01-03T00:00:00Z"), 3]]);
  expect(rangeCloses(bars, "All")).toHaveLength(2);
  expect(rangeCloses({ items: [] }, "1Y")).toEqual([]);
});

const aud = {
  symbol: "AUDCNY=X",
  pair: { base: "AUD", quote: "CNY" },
  currency: "CNY",
  price: 5,
  previous_close: 4,
  day_open: 2.5,
  day_high: 5,
  day_low: 2,
  high_52w: 10,
  low_52w: 1,
  session: null,
  spark: { points: [["2030-01-01T00:00:00Z", 4]] },
  week: {
    points: [
      ["2029-12-26T00:00:00Z", 2],
      ["2030-01-01T00:00:00Z", 4],
    ],
  },
} as unknown as Instrument;

test("a flipped pair quotes the other way round", () => {
  const f = invert(aud);
  expect(f.pair && pairLabel(f.pair)).toBe("CNY/AUD");
  expect([
    f.symbol,
    f.currency,
    f.price,
    f.previous_close,
    f.day_open,
    f.day_high,
    f.day_low,
  ]).toEqual(["AUDCNY=X", "AUD", 0.2, 0.25, 0.4, 0.5, 0.2]);
});

test("a range compares the price with its first close; a flip inverts the bars", () => {
  const ok = {
    status: "ok" as const,
    sample: { data: { items: [{ id: "2030-01-01", close: 4 }] }, received_at: "" },
  };
  expect(series(aud, "1D", null, false).pct).toBe(25);
  expect(series(aud, "1Y", ok, false).pct).toBe(25);
  expect(series(invert(aud), "1Y", ok, true).pct).toBeCloseTo(-20);
  expect(series(aud, "1Y", { status: "loading" }, false).loading).toBe(true);
});

test("prices keep five significant digits below 1000", () => {
  expect(formatPrice(7066.4, "en")).toBe("7,066");
  expect(formatPrice(4.883, "en")).toBe("4.8830");
  expect(formatPrice(77.73, "en")).toBe("77.730");
  expect(formatPrice(null, "en")).toBe("–");
});

test("a week comes from the quote's own intraday series, flipped with it", () => {
  const w = series(aud, "1W", null, false);
  expect([w.points.length, w.base, w.pct]).toEqual([2, 2, 150]);
  expect(series(invert(aud), "1W", null, true).base).toBe(0.5);
});

test("a change is written by its size", () => {
  expect(formatChange(1.234, false, "en")).toBe("1.23%");
  expect(formatChange(-11.54, false, "en")).toBe("11.5%");
  expect(formatChange(197.49, false, "en")).toBe("197%");
  expect(formatChange(3800.08, false, "en")).toBe("3.8K%");
  expect(formatChange(327326.4, false, "zh-CN")).toBe("327K%");
  expect(formatChange(6885, true, "en")).toBe("6.89K");
  expect(formatChange(0.012345, true, "en")).toBe("0.0123");
  expect(formatChange(null, true, "en")).toBe("–");
});

test.each(["en", "zh-CN"])("changes use uppercase compact suffixes in %s", (locale) => {
  expect(formatChange(1000, true, locale)).toBe("1K");
  expect(formatChange(-1250000, false, locale)).toBe("1.25M%");
  expect(formatChange(2500000000, true, locale)).toBe("2.5B");
});

test("a change written as zero goes no way", () => {
  const ways = (asAmount: boolean) =>
    [0.005, -0.005, 0.0049, -0.0049, 0, null].map((v) => directionOf(v, asAmount));
  expect(ways(false)).toEqual(["up", "down", undefined, undefined, undefined, undefined]);
  expect(ways(true)).toEqual(["up", "down", "up", "down", undefined, undefined]);
});

test("an option the widget does not have is refused", () => {
  const ctx = {
    now: 0,
    text: en,
    size: "large",
    detail: () => ({ status: "loading" as const }),
    detailOf: () => undefined,
  } as const;
  expect(markets.render({ history: "bars" }, {}, ctx)).toEqual({
    ok: false,
    error: "options.history is not an option of this widget",
  });
  expect(markets.render({ pairs: true }, {}, ctx).ok).toBe(true);
});

test("a pair's row has the swap button; the unit is picked from two named options", () => {
  const ins = (pair: Instrument["pair"]) => ({
    id: "aaa",
    name: "AAA",
    symbol: "AAA",
    pair,
    price: 2,
    previous_close: 1,
    session: null,
    spark: { points: [] },
    week: { points: [] },
  });
  const row = (pair: Instrument["pair"]) => {
    const data = { hasValue: true, value: { items: [ins(pair)] }, freshness: "fresh" as const };
    const r = markets.render(
      { pairs: true },
      { data },
      {
        now: 0,
        text: en,
        size: "large",
        detail: () => ({ status: "loading" }),
        detailOf: () => undefined,
      },
    );
    return r.ok ? renderToStaticMarkup(r.value) : r.error;
  };
  expect(row({ base: "AUD", quote: "CNY" })).toContain(`aria-label="${en.quote.flip}"`);
  const html = row(null);
  expect(html).not.toContain(en.quote.flip);
  expect(html).toContain(`aria-pressed="true" aria-label="${en.quote.asPercent}"`);
  expect(html).toContain(`aria-pressed="false" aria-label="${en.quote.asAmount}"`);
});

test("names and the list link to the configured site, and to nothing without one", () => {
  const ins = {
    id: "usd-aud",
    name: "AAA",
    pair: null,
    price: 2,
    previous_close: 1,
    session: null,
    spark: { points: [] },
    week: { points: [] },
  };
  const html = (site: string | undefined) => {
    const r = markets.render(
      {},
      { data: { hasValue: true, value: { items: [ins] }, freshness: "fresh" } },
      {
        now: 0,
        text: en,
        size: "large",
        detail: () => ({ status: "loading" }),
        detailOf: () => undefined,
      },
    );
    return r.ok
      ? renderToStaticMarkup(createElement(MarketsSite.Provider, { value: site }, r.value))
      : r.error;
  };
  const linked = html("https://markets.example.test/");
  expect(linked).toContain('href="https://markets.example.test/#/usd-aud"');
  expect(linked).toContain('href="https://markets.example.test/#/"');
  expect(html(undefined)).not.toContain("<a ");
  expect(html(undefined)).toContain("AAA");
});

const { markets_site: addresses } = JSON.parse(
  readFileSync(new URL("../../../contracts/config/vectors.json", import.meta.url), "utf8"),
) as { markets_site: { url: string; id: string | null; href: string }[] };

test.each(addresses)("a link follows the configuration contract: $href", ({ url, id, href }) => {
  expect(siteHref(url, id ?? undefined)).toBe(href);
});

test("only a row without a price is marked, and it draws and flips nothing", () => {
  const items = [
    { ...aud, id: "aaa", name: "AAA", spark: aud.week },
    { ...aud, id: "bbb", name: "BBB", spark: aud.week, price: null },
  ];
  const r = markets.render(
    { pairs: true },
    { data: { hasValue: true, value: { items }, freshness: "fresh" as const } },
    {
      now: 0,
      text: en,
      size: "large",
      detail: () => ({ status: "loading" }),
      detailOf: () => undefined,
    },
  );
  const html = r.ok ? renderToStaticMarkup(r.value) : "";
  const [priced, unpriced] = html.split(/<div class="mk-row(?!s)/).slice(1);
  expect(priced).not.toContain(en.quote.noPrice);
  expect(priced).toContain(en.quote.flip);
  expect(priced).toContain("chart-base");
  expect(unpriced).toContain(en.quote.noPrice);
  expect(unpriced).not.toContain(en.quote.flip);
  expect(unpriced).not.toContain("chart-base");
  expect(unpriced?.match(/–/g)).toHaveLength(2);
});

test("the day's chart spans the session, and the line covers only its part", () => {
  const session = { start: "2030-01-01T10:00:00Z", end: "2030-01-01T20:00:00Z" };
  const at = (h: number) => Date.UTC(2030, 0, 1, h);
  const span = (...hours: number[]) =>
    sessionSpan(
      { ...aud, session },
      hours.map((h) => [at(h), 4] as const),
    );
  expect(span(10)).toEqual([at(10), at(20)]);
  expect(span(9, 21)).toEqual([at(9), at(21)]);
  expect(span(-14, -4)).toBeUndefined(); // the day before, ahead of the opening
  expect(span()).toBeUndefined();
  expect(sessionSpan(aud, [[at(10), 4]])).toBeUndefined();

  const spark = { points: [10, 11].map((h) => [new Date(at(h)).toISOString(), h] as const) };
  const r = markets.render(
    {},
    {
      data: {
        hasValue: true,
        value: { items: [{ ...aud, id: "aaa", name: "AAA", session, spark }] },
        freshness: "fresh",
      },
    },
    {
      now: at(11),
      text: en,
      size: "large",
      detail: () => ({ status: "loading" }),
      detailOf: () => undefined,
    },
  );
  const html = r.ok ? renderToStaticMarkup(r.value) : "";
  expect(html).toMatch(/d="M0\.00,[\d.]+ L10\.00,/); // one hour of ten
});
