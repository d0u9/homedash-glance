import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// Biome's noJsxLiterals sees JSX text only. This covers the attributes a
// user reads: a string literal holding a letter there is a display string.
const textAttribute =
  /\b(title|alt|aria-label|placeholder)=(?:"([^"]*)"|\{\s*["'`]([^"'`]*)["'`]\s*\})/gu;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return p.endsWith(".tsx") && !p.includes(".test.") ? [p] : [];
  });
}

it("text attributes come from the catalog", () => {
  const root = new URL(".", import.meta.url).pathname;
  const found = files(root).flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(textAttribute)]
      .filter((m) => /\p{L}/u.test(m[2] ?? m[3] ?? ""))
      .map((m) => `${f}: ${m[0]}`),
  );
  expect(found).toEqual([]);
});
