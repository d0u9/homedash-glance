import { expect, test } from "vitest";
import { en } from "../i18n/en";
import { notice } from "./App";

test("the notice names a failed plugin list once the page is connected", () => {
  expect(notice("open", false, en)).toBe("");
  expect(notice("open", true, en)).toBe(en.pluginsFailed);
  expect(notice("connecting", true, en)).toBe(en.reconnecting);
  expect(notice("closed", true, en)).toBe(en.disconnected);
});
