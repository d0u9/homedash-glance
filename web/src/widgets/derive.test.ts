import { expect, test } from "vitest";
import type { Instrument } from "../kinds/quote";
import type { HomedashSensor } from "../kinds/sensor";
import type { Place } from "../kinds/weather";
import { changePct, formatChange, formatPrice, trading } from "../market/quote";
import { sections } from "./sensors";
import { ago } from "./time";
import { tempRange, upcomingHours, wmo } from "./weather";

const ins = (over: Partial<Instrument>): Instrument => ({
  id: "aaa",
  name: "AAA",
  symbol: "AAA",
  currency: "USD",
  timezone: "America/New_York",
  price: 110,
  previous_close: 100,
  day_high: null,
  day_low: null,
  high_52w: null,
  low_52w: null,
  as_of: null,
  session: { start: "2026-12-14T14:30:00Z", end: "2026-12-14T21:00:00Z" },
  spark: { points: [] },
  ...over,
});

test("quote change and trading are computed", () => {
  expect(changePct(ins({}))).toBe(10);
  expect(changePct(ins({ price: null }))).toBeNull();
  expect(changePct(ins({ previous_close: 0 }))).toBeNull();
  expect(trading(ins({}), Date.parse("2026-12-14T15:00:00Z"))).toBe(true);
  expect(trading(ins({}), Date.parse("2026-12-14T21:00:00Z"))).toBe(false);
  expect(trading(ins({ session: null }), Date.parse("2026-12-14T15:00:00Z"))).toBe(false);
});

test("sensor sections follow group order, ungrouped last, empty groups dropped", () => {
  const m = (id: string, group: string | null) => ({
    id,
    name: id,
    group,
    quantity: "temperature",
    unit: "°C",
    value: 20,
    updated_at: null,
    ref: null,
  });
  const data: HomedashSensor = {
    groups: [
      { id: "b", name: "B" },
      { id: "a", name: "A" },
      { id: "e", name: "E" },
    ],
    items: [m("x", "a"), m("y", null), m("z", "b")],
  };
  expect(sections(data).map((s) => [s.id, s.items.map((i) => i.id)])).toEqual([
    ["b", ["z"]],
    ["a", ["x"]],
    ["", ["y"]],
  ]);
});

test("weather codes, hours and ranges", () => {
  expect(wmo(0).group).toBe("clear");
  expect(wmo(95).group).toBe("thunderstorm");
  expect(wmo(null).group).toBe("unknown");
  const h = (time: string) => ({
    time,
    weather_code: 0,
    temperature: 1,
    precipitation_probability: 0,
  });
  const p = {
    hours: [h("2026-12-14T00:00:00Z"), h("2026-12-14T01:00:00Z"), h("2026-12-14T02:00:00Z")],
  };
  const now = Date.parse("2026-12-14T01:30:00Z");
  expect(upcomingHours(p as Place, now, 5).map((x) => x.time.slice(11, 13))).toEqual(["01", "02"]);
  const d = (lo: number | null, hi: number | null) => ({
    temperature_min: lo,
    temperature_max: hi,
  });
  expect(tempRange([d(5, 10), d(null, 12), d(3, null)] as Place["days"])).toEqual([3, 12]);
});

test("prices and changes are written in the locale, a missing one as a dash", () => {
  expect(formatPrice(1234.5, "en")).toBe("1,234.50");
  expect(formatPrice(null, "en")).toBe("–");
  expect(formatChange(1.234, "en")).toBe("+1.23%");
  expect(formatChange(0, "en")).toBe("0.00%");
  expect(formatChange(null, "en")).toBe("–");
});

test("ago picks the largest whole unit", () => {
  const now = Date.parse("2030-01-02T12:00:00Z");
  expect(ago("2030-01-02T11:55:00Z", now, "en")).toBe("5 minutes ago");
  expect(ago("2030-01-02T09:00:00Z", now, "en")).toBe("3 hours ago");
  expect(ago("2029-12-31T12:00:00Z", now, "en")).toBe("2 days ago");
});
