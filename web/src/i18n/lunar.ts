import type { Day } from "../kinds/calendar";

// The Chinese calendar is in Chinese whatever the page's language, so its words are no
// catalog's: the lunar days' are here, and homedash.calendar brings those of solar terms and
// festivals.
const DIGITS = [..."一二三四五六七八九十"];
const MONTHS = ["正月", ...DIGITS.slice(1).map((d) => `${d}月`), "冬月", "腊月"];
const DAYS = [
  ...DIGITS.map((d) => `初${d}`),
  ...DIGITS.slice(0, 9).map((d) => `十${d}`),
  "二十",
  ...DIGITS.slice(0, 9).map((d) => `廿${d}`),
  "三十",
];

// CHINESE marks such text on a page in another language, for its voice and fonts.
export const CHINESE = "zh-CN";

type Lunar = NonNullable<Day["lunar"]>;

const monthName = ({ leap, month }: Lunar) => `${leap ? "闰" : ""}${MONTHS[month - 1]}`;

// lunarName is the lunar month and day, such as 闰四月初五.
export const lunarName = (lunar: Lunar) => `${monthName(lunar)}${DAYS[lunar.day - 1]}`;

// lunarLabel is the lunar day alone, or the month's name on its first day.
export const lunarLabel = (lunar: Lunar) =>
  lunar.day === 1 ? monthName(lunar) : (DAYS[lunar.day - 1] ?? "");
