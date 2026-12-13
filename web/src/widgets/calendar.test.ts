import { expect, test } from "vitest";
import { catalogFor } from "../i18n/catalog";
import type { Day } from "../kinds/calendar";
import { badge, lunarName, subLabel } from "./calendar";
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
