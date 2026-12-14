import { expect, test } from "vitest";
import { addMonths, monthDays, plainDays } from "./month";

test("months step across years", () => {
  expect(addMonths("2026-12", 1)).toBe("2027-01");
  expect(addMonths("2027-01", -1)).toBe("2026-12");
  expect(addMonths("2027-03", -14)).toBe("2026-01");
});

test("plain days fill the month", () => {
  expect(plainDays("2028-02")).toHaveLength(29);
  expect(plainDays("2027-02").at(-1)?.id).toBe("2027-02-28");
});

test("monthDays takes the first source covering the whole month", () => {
  const partial = plainDays("2027-02")
    .slice(0, 10)
    .map((d) => ({ ...d, solar_term: "x" }));
  const full = plainDays("2027-02").map((d) => ({ ...d, festivals: ["y"] }));
  expect(monthDays("2027-02", [partial, full])[0]?.festivals).toEqual(["y"]);
  expect(monthDays("2027-02", [partial])[0]?.festivals).toEqual([]);
});
