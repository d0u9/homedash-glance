import { expect, test } from "vitest";
import type { Place } from "../kinds/weather";
import { daysFrom, rainBlocks } from "./weather";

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
