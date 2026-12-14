import { describe, expect, it, test } from "vitest";
import { catalogFor } from "../i18n/catalog";
import type { Day } from "../kinds/calendar";
import { badge, lunarName, nextTerm, subLabel, upcomingHolidays } from "./calendar";
import { mondayIndex, weekdayNames } from "./time";

const t = catalogFor("zh-CN").calendar;
const day = (over: Partial<Day>): Day => ({
  id: "2026-12-13",
  lunar: { year: "丙午", month: 11, day: 5, leap: false },
  solar_term: null,
  festivals: [],
  holidays: [],
  ...over,
});

test("subLabel prefers festival, then solar term, then lunar day", () => {
  expect(subLabel(day({ festivals: ["腊八"], solar_term: "冬至" }), t)).toBe("腊八");
  expect(subLabel(day({ solar_term: "冬至" }), t)).toBe("冬至");
  expect(subLabel(day({}), t)).toBe("初五");
  expect(subLabel(day({ lunar: { year: "丙午", month: 12, day: 1, leap: false } }), t)).toBe(
    "腊月",
  );
  expect(subLabel(day({ lunar: null }), t)).toBe("");
});

test("lunarName marks leap months", () => {
  expect(lunarName({ year: "丙午", month: 4, day: 15, leap: true }, t)).toBe("闰四月十五");
});

test("badge marks days off before make-up working days", () => {
  const h = (off: boolean) => [{ region: "cn", id: "new-year", name: "元旦", off }];
  expect(badge(day({}), t)).toBeUndefined();
  expect(badge(day({ holidays: h(false) }), t)).toBe("班");
  expect(badge(day({ holidays: h(true) }), t)).toBe("休");
});

test("weekdays are computed from the date", () => {
  expect(mondayIndex("2026-12-13")).toBe(6);
  expect(mondayIndex("2026-12-14")).toBe(0);
  expect(weekdayNames("zh-CN")[0]).toBe("一");
});

describe("coming days", () => {
  const at = (id: string, extra: Partial<Day> = {}): Day => ({
    id,
    lunar: null,
    solar_term: null,
    festivals: [],
    holidays: [],
    ...extra,
  });
  const ny = { region: "cn", id: "cn-new-year", name: "元旦", off: true };
  const items = [
    at("2026-12-20"),
    at("2026-12-22", { solar_term: "冬至" }),
    at("2027-01-01", { holidays: [ny] }),
    at("2027-01-02", { holidays: [ny] }),
    at("2027-01-04", { holidays: [{ ...ny, off: false }] }),
    at("2027-01-05", { solar_term: "小寒" }),
  ];

  it("lists each holiday once, at its first day off", () => {
    expect(upcomingHolidays(items, "2026-12-20", 4)).toEqual([
      { name: "元旦", date: "2027-01-01", days: 12 },
    ]);
  });

  it("finds the next solar term after today", () => {
    expect(nextTerm(items, "2026-12-22")).toEqual({ name: "小寒", date: "2027-01-05", days: 14 });
  });

  it("names a day off before its festival", () => {
    expect(subLabel(items[2] as Day, t)).toBe("元旦");
  });
});
