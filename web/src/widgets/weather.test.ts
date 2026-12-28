import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import days from "../../../contracts/calendar/valid/two-months.json";
import places from "../../../contracts/weather/valid/places.json";
import { fill } from "../i18n/catalog";
import { en } from "../i18n/en";
import type { Place } from "../kinds/weather";
import { calendar } from "./calendar";
import { daysFrom, rainBlocks, weather } from "./weather";

const hour = (time: string, p: number | null) => ({
  time,
  weather_code: 2,
  temperature: 10,
  precipitation_probability: p,
});
const place = {
  timezone: "UTC",
  days: ["2030-01-01", "2030-01-02", "2030-01-03"].map((date) => ({ date })),
  hours: [
    hour("2030-01-01T00:00:00Z", 10),
    hour("2030-01-01T03:00:00Z", 40),
    hour("2030-01-01T05:00:00Z", null),
    hour("2030-01-01T23:00:00Z", 70),
    hour("2030-01-02T00:00:00Z", 90),
  ],
} as unknown as Place;

test("rainBlocks keeps each block's highest chance within the local day", () => {
  expect(rainBlocks(place, "2030-01-01", 4)).toEqual([40, null, null, null, null, 70]);
  expect(rainBlocks({ ...place, timezone: "Asia/Shanghai" }, "2030-01-01", 4)).toEqual([
    null,
    null,
    40,
    null,
    null,
    null,
  ]);
});

test("daysFrom starts at the date", () => {
  expect(daysFrom(place, "2030-01-02", 5).map((d) => d.date)).toEqual(["2030-01-02", "2030-01-03"]);
});

const context = {
  now: Date.parse("2026-12-13T05:00:00Z"),
  text: en,
  detail: () => ({ status: "loading" as const }),
  detailOf: () => undefined,
};
const fresh = (value: unknown) => ({ hasValue: true, value, freshness: "fresh" }) as never;
const inputs = {
  weather: { data: fresh(places) },
  calendar: { data: fresh(days), weather: fresh(places) },
};
const stops = [
  { at: 0, color: "#0000ff" },
  { at: 30, color: "#ff0000" },
];

test.each([
  ["weather", "large", weather.render],
  ["calendar", "xlarge", calendar.render],
] as const)("the %s in %s colours its lines by the setting", (type, size, render) => {
  const html = (options: Record<string, unknown>) => {
    const made = render(options, inputs[type], { ...context, size });
    return made.ok ? renderToStaticMarkup(made.value) : made.error;
  };
  const charts = (markup: string) => markup.match(/class="chart-plot"/g)?.length ?? 0;
  const plain = html({});
  expect(plain).not.toContain("linearGradient");
  expect(charts(plain)).toBeGreaterThan(0);
  const coloured = html({ colors: stops });
  expect(charts(coloured)).toBe(charts(plain));
  expect(coloured.match(/<linearGradient/g)?.length ?? 0).toBe(charts(plain));
  expect(coloured.match(/stop-color:#0000ff/g)?.length ?? 0).toBe(charts(plain));
  expect(html({ colors: [] })).toBe(fill(en.option.wrong, { name: "colors" }));
});
