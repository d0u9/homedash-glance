import { expect, test } from "vitest";
import { badge, subLabel } from "./calendar";

const day = (over: object) => ({
  date: "2026-12-13",
  weekday: 7,
  lunar: { label: "十一月初五", day: 5, year: "丙午", zodiac: "马" },
  term: null,
  festivals: [],
  holidays: [],
  ...over,
});

test("subLabel prefers festival, then term, then lunar day", () => {
  expect(subLabel(day({ festivals: ["腊八"], term: "冬至" }))).toBe("腊八");
  expect(subLabel(day({ term: "冬至" }))).toBe("冬至");
  expect(subLabel(day({}))).toBe("初五");
  expect(subLabel(day({ lunar: { label: "腊月初一", day: 1, year: "丙午", zodiac: "马" } }))).toBe(
    "腊月",
  );
});

test("badge marks days off before make-up working days", () => {
  expect(badge(day({}))).toBeUndefined();
  expect(badge(day({ holidays: [{ region: "cn", name: "元旦", off: false }] }))).toBe("Work");
  expect(badge(day({ holidays: [{ region: "cn", name: "元旦", off: true }] }))).toBe("Off");
});
