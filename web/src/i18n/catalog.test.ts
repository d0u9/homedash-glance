import { expect, test } from "vitest";
import { catalogFor, catalogs, fill } from "./catalog";

test("catalogs have unique locales and full lunar tables", () => {
  expect(new Set(catalogs.map((c) => c.locale)).size).toBe(catalogs.length);
  for (const c of catalogs) {
    expect(c.calendar.lunarMonths).toHaveLength(12);
    expect(c.calendar.lunarDays).toHaveLength(30);
  }
});

test("zh-CN lunar names", () => {
  const { lunarMonths, lunarDays } = catalogFor("zh-CN").calendar;
  expect([lunarMonths[0], lunarMonths[10], lunarMonths[11]]).toEqual(["正月", "冬月", "腊月"]);
  expect([
    lunarDays[0],
    lunarDays[9],
    lunarDays[10],
    lunarDays[19],
    lunarDays[20],
    lunarDays[29],
  ]).toEqual(["初一", "初十", "十一", "二十", "廿一", "三十"]);
});

test("unknown locale falls back to English; fill keeps unknown keys", () => {
  expect(catalogFor("xx").locale).toBe("en");
  expect(fill("{a} {b}", { a: 1 })).toBe("1 {b}");
});
