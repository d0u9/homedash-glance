import { expect, test } from "vitest";
import { catalogFor, catalogs, fill, nameOf } from "./catalog";

test("catalogs have unique locales", () => {
  expect(new Set(catalogs.map((c) => c.locale)).size).toBe(catalogs.length);
});

test("unknown locale falls back to English; fill keeps unknown keys", () => {
  expect(catalogFor("xx").locale).toBe("en");
  expect(fill("{a} {b}", { a: 1 })).toBe("1 {b}");
});

test("a locale finds the catalog of its language", () => {
  expect(catalogFor("zh-Hans-CN").locale).toBe("zh-CN");
  expect(catalogFor("ZH").locale).toBe("zh-CN");
  expect(catalogFor("en-AU").locale).toBe("en");
  expect(catalogFor(undefined).locale).toBe("en");
});

test("names come from the deployment's table of the page's language, or stay as they are", () => {
  const tables = { en: { "Living rm": "Living room" }, zh: { "Living rm": "客厅" } };
  expect(nameOf("Living rm", catalogFor("en-AU", tables))).toBe("Living room");
  expect(nameOf("Living rm", catalogFor("zh-CN", tables))).toBe("客厅");
  expect(nameOf("Hall", catalogFor("en", tables))).toBe("Hall");
  expect(nameOf("constructor", catalogFor("en", tables))).toBe("constructor");
  expect(nameOf("Living rm", catalogFor("en"))).toBe("Living rm");
});
