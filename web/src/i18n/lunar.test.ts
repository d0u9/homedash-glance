import { expect, test } from "vitest";
import { lunarLabel, lunarName } from "./lunar";

const date = (month: number, day: number, leap = false) => ({ year: "丙午", month, day, leap });

test("lunar months and days go by their Chinese names", () => {
  const names = [date(1, 1), date(2, 10), date(10, 11), date(11, 20), date(12, 21), date(12, 30)];
  expect(names.map(lunarName)).toEqual([
    "正月初一",
    "二月初十",
    "十月十一",
    "冬月二十",
    "腊月廿一",
    "腊月三十",
  ]);
  expect(lunarName(date(4, 15, true))).toBe("闰四月十五");
});

test("under a day's number stands the day, or the month on its first day", () => {
  expect(lunarLabel(date(11, 5))).toBe("初五");
  expect(lunarLabel(date(12, 1))).toBe("腊月");
  expect(lunarLabel(date(4, 1, true))).toBe("闰四月");
});
