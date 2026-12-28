import { expect, test } from "vitest";
import { catalogFor } from "../i18n/catalog";
import { en } from "../i18n/en";
import { localeOf, notice, titleOf } from "./App";

test("the notice names a failed plugin list once the page is connected", () => {
  expect(notice("open", false, en)).toBe("");
  expect(notice("open", true, en)).toBe(en.pluginsFailed);
  expect(notice("connecting", true, en)).toBe(en.reconnecting);
  expect(notice("closed", true, en)).toBe(en.disconnected);
});

test("the picked language wins over the configured one, and that over the browser's", () => {
  expect(localeOf("en", "zh-CN", "fr")).toBe("en");
  expect(localeOf(null, "zh-CN", "fr")).toBe("zh-CN");
  expect(localeOf(null, undefined, "fr")).toBe("fr");
});

test("the tab's title is in the page's language", () => {
  const text = catalogFor("en", { en: { Hse: "House" } });
  expect(titleOf("Hse", text)).toBe("House");
  expect(titleOf("Home", text)).toBe("Home");
  expect(titleOf(undefined, text)).toBeUndefined();
});
