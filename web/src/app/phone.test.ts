import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("phone styles never reach the desktop layout", () => {
  const css = readFileSync(new URL("./phone.css", import.meta.url), "utf8");
  const selectors = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@media[^{]*\{/g, "")
    .split("}")
    .map((rule) => rule.split("{")[0]?.trim() ?? "")
    .filter(Boolean)
    .flatMap((list) => list.split(","))
    .map((s) => s.trim());
  expect(selectors.length).toBeGreaterThan(0);
  expect(selectors.filter((s) => !/^\.phone(\s|$)/.test(s))).toEqual([]);
});
