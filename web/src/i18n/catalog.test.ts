import { expect, test } from "vitest";
import { catalogFor, catalogs, fill } from "./catalog";

test("catalogs have unique locales", () => {
  expect(new Set(catalogs.map((c) => c.locale)).size).toBe(catalogs.length);
});

test("unknown locale falls back to English; fill keeps unknown keys", () => {
  expect(catalogFor("xx").locale).toBe("en");
  expect(fill("{a} {b}", { a: 1 })).toBe("1 {b}");
});
