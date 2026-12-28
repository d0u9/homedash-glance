import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, test } from "vitest";
import { catalogFor } from "../i18n/catalog";
import { mondayIndex, weekdayNames } from "../i18n/time";
import type { Day } from "../kinds/calendar";
import { calendar, dayOff, marked, nextTerm, upcomingHolidays } from "./calendar";
import { plainDays } from "./month";

const day = (over: Partial<Day>): Day => ({
  id: "2026-12-13",
  lunar: { year: "丙午", month: 11, day: 5, leap: false },
  solar_term: null,
  festivals: [],
  holidays: [],
  ...over,
});

test("festivals and solar terms are marks", () => {
  expect(marked(day({ solar_term: "冬至" }))).toBe(true);
  expect(marked(day({ festivals: ["腊八"] }))).toBe(true);
  expect(marked(day({}))).toBe(false);
});

test("a day off is told from a make-up working day", () => {
  const h = (...offs: boolean[]) =>
    offs.map((off, i) => ({ region: `r-${i}`, id: "new-year", name: "元旦", off }));
  expect(dayOff(day({}))).toBeUndefined();
  expect(dayOff(day({ holidays: h(false) }))).toBe(false);
  expect(dayOff(day({ holidays: h(true) }))).toBe(true);
  expect(dayOff(day({ holidays: h(false, true) }))).toBe(true);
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
});

test("only a day off is drawn as one", () => {
  const h = (off: boolean) => [{ region: "xx", id: "new-year", name: "New Year", off }];
  const special: Record<string, boolean> = { "2026-12-14": true, "2026-12-15": false };
  // The month's data counts only when it has every day.
  const items = plainDays("2026-12").map((d) => {
    const off = special[d.id];
    return off === undefined ? d : { ...d, holidays: h(off) };
  });
  const value = { timezone: "Asia/Shanghai", regions: [], items };
  const drawn = calendar.render(
    {},
    { data: { value, hasValue: true, freshness: "fresh" } },
    {
      now: Date.parse("2026-12-13T04:00:00Z"),
      text: catalogFor("en"),
      size: "large",
      detail: () => ({ status: "loading" }),
      detailOf: () => undefined,
    },
  );
  if (!drawn.ok) throw Error(drawn.error);
  const days = renderToStaticMarkup(drawn.value)
    .split("<button")
    .filter((b) => /class="day\b/.test(b));
  const off = days.filter((b) => /class="day[^"]*\boff\b/.test(b));
  expect(off).toHaveLength(1);
  expect(off[0]).toContain('<span class="badge">H</span><span class="num">14</span>');
  expect(days.join("")).toContain('<span class="badge">W</span><span class="num">15</span>');
});
