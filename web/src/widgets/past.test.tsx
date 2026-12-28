import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DetailState } from "../data/details";
import { catalogFor } from "../i18n/catalog";
import type { HomedashPast, PastSpan } from "../kinds/past";
import type { Measurement } from "../kinds/sensor";
import { curveOf, type PastOf, PastView, Spark, ticksOf } from "./past";
import { SensorList } from "./sensors";

const hour = 3_600_000;
const text = catalogFor("en");
const now = Date.parse("2026-01-05T03:10:00Z");
const iso = (t: number) => new Date(t).toISOString();
// span has a point an hour, as many hours before 03:00 as are named.
const span = (hours: number, ago: number[], id = "24h"): PastSpan => {
  const to = Date.parse("2026-01-05T03:00:00Z");
  return {
    id,
    from: iso(to - hours * hour),
    to: iso(to),
    step_seconds: 3600,
    points: ago.map((h) => ({ at: iso(to - h * hour), mean: 20 + h, low: 19 + h, high: 21 + h })),
  };
};
const m: Measurement = {
  id: "a-temperature",
  name: "Desk",
  group: "hall",
  quantity: "temperature",
  unit: "°C",
  value: 20.4,
  updated_at: null,
  ref: null,
};
const got = (data: HomedashPast): DetailState => ({
  status: "ok",
  sample: { data } as Extract<DetailState, { status: "ok" }>["sample"],
});
const pastOf = (state: DetailState, more: Partial<PastOf> = {}): PastOf => ({
  read: () => state,
  now,
  colors: undefined,
  picked: undefined,
  onPick: () => undefined,
  ...more,
});

describe("curveOf", () => {
  it("counts back from now, breaks where steps are missing and ends at the current value", () => {
    const { x, mean, low, high } = curveOf(span(24, [25, 4, 3, 1]), now, 20.4);
    expect(x).toEqual([now - 24 * hour, now]);
    // The point of 25 hours ago is before the chart; each other stands in the middle of its hour.
    const minutes = (at: number) => Math.round((at - Date.parse("2026-01-05T03:00:00Z")) / 60_000);
    expect(mean.map(([at, v]) => [minutes(at), v])).toEqual([
      [-210, 24],
      [-150, 23],
      [-120, null],
      [-30, 21],
      [10, 20.4],
    ]);
    expect([low[0]?.[1], high[0]?.[1], low.length, high.length]).toEqual([23, 25, 5, 5]);
  });

  it("does not join the current value to a past that ended long ago, or one that is lost", () => {
    const last = (ago: number[], current: number | null) =>
      curveOf(span(24, ago), now, current).mean.at(-1)?.[1];
    expect([last([3, 2], 20.4), last([9, 8], 20.4), last([3, 2], null)]).toEqual([20.4, 28, 22]);
    expect(curveOf(span(24, []), now, 20.4).mean).toEqual([]);
  });
});

it("puts round times under a chart, and now at its end", () => {
  const at = (iso: string) => new Date(iso).getTime(); // in the reader's zone
  const ticks = (from: string, to: string) =>
    ticksOf([at(from), at(to)], text).map((t) => [new Date(t.x).getHours(), t.text]);
  expect(ticks("2026-01-04T13:20", "2026-01-05T13:20")).toEqual([
    [18, "18:00"],
    [0, "00:00"],
    [6, "06:00"],
    [13, "Now"], // 12:00 would touch it
  ]);
  const week = ticks("2026-01-01T13:20", "2026-01-08T13:20");
  expect(week.map(([, t]) => t)).toEqual(["Fri", "Sat", "Sun", "Mon", "Tue", "Wed", "Now"]);
  expect(ticks("2026-01-01T00:00", "2026-01-31T00:00")).toHaveLength(7);
});

describe("PastView", () => {
  const view = (state: DetailState, of = m) =>
    renderToStaticMarkup(<PastView room="Hall" m={of} past={pastOf(state)} text={text} />);

  it("names the sensor, offers the spans there are and says where it was highest and lowest", () => {
    const html = view(got({ unit: "°C", items: [span(24, [4, 3, 2, 1]), span(168, [4], "7d")] }));
    const words = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    for (const said of ["Hall Desk", "20 .4°", "24 hours", "7 days", "High 25.0°", "Low 20.0°"])
      expect(words).toContain(said);
  });

  it("says so when there is no past, when it is in another unit and when it cannot be had", () => {
    const none = got({ unit: null, items: [span(24, [])] });
    const other = got({ unit: "°F", items: [span(24, [2, 1])] });
    for (const state of [none, other, got({ unit: null, items: [] })])
      expect(view(state)).toContain(text.past.none);
    expect(view({ status: "error", error: null })).toContain(text.past.failed);
    const loading = view({ status: "loading" });
    expect([text.past.none, text.past.failed].some((t) => loading.includes(t))).toBe(false);
  });
});

it("offers the past of temperatures alone, and only where it can be had", () => {
  const damp = { ...m, id: "b-humidity", name: "Loose", quantity: "humidity", unit: "%" };
  const list = (past?: PastOf) =>
    renderToStaticMarkup(
      <SensorList
        data={{ groups: [{ id: "hall", name: "Hall" }], items: [m, damp] }}
        past={past}
        text={text}
      />,
    );
  const state = got({ unit: "°C", items: [span(24, [3, 2, 1])] });
  const buttons = (html: string) => [...html.matchAll(/<button[^>]*>/g)].map(([b]) => b);
  expect(buttons(list())).toEqual([]);
  const [one, ...more] = buttons(list(pastOf(state, { picked: m.id })));
  expect(more).toEqual([]);
  expect(one).toContain('aria-label="Show how Desk was"');
  expect(one).toContain('aria-pressed="true"');
});

it("draws nothing in a row until the past has come", () => {
  const paths = (state: DetailState) =>
    renderToStaticMarkup(<Spark m={m} past={pastOf(state)} />).split("<path").length - 1;
  expect(paths({ status: "loading" })).toBe(0);
  expect(paths(got({ unit: "°C", items: [span(24, [3, 2, 1])] }))).toBe(1);
});

// homedash.past version 1.
it("shows every valid sample of the contract", () => {
  const dir = new URL("../../../contracts/past/valid/", import.meta.url);
  for (const name of readdirSync(dir)) {
    const data: HomedashPast = JSON.parse(readFileSync(new URL(name, dir), "utf8"));
    const [first] = data.items;
    const past = pastOf(got(data), { now: Date.parse(first?.to ?? "") });
    const html = renderToStaticMarkup(<PastView room={null} m={m} past={past} text={text} />);
    const empty = data.items.every((s) => s.points.length === 0);
    expect([name, html.includes(text.past.none)]).toEqual([name, empty]);
    expect([name, html.includes("chart-band")]).toEqual([name, !empty]);
  }
});
