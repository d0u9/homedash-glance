import { expect, it } from "vitest";
import { nextPage } from "./pager";

it("wraps past either end", () => {
  expect(nextPage(0, 1, 3)).toBe(1);
  expect(nextPage(2, 1, 3)).toBe(0);
  expect(nextPage(0, -1, 3)).toBe(2);
  expect(nextPage(0, 1, 0)).toBe(0);
});
