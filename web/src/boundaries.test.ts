import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const root = new URL(".", import.meta.url).pathname;

function imports(dir: string): { file: string; from: string }[] {
  return readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))
    .flatMap((f) => {
      const file = join(root, dir, f);
      const found = readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g);
      return Array.from(found, (m) => ({ file: relative(root, file), from: m[1] ?? "" }));
    });
}

it("the only package the page is built from is React: no chart library", () => {
  const packages = imports(".").filter((i) => !i.from.startsWith("."));
  expect(packages.filter((i) => !/^react(-dom)?(\/|$)/.test(i.from))).toEqual([]);
});

it("market computation depends on kinds, time and the chart's point type only", () => {
  const allowed = /^(\.\/\w+|\.\.\/(kinds\/\w+|i18n\/time|chart\/scale))$/;
  expect(imports("market").filter((i) => !allowed.test(i.from))).toEqual([]);
});

// owners are the only files that may use a browser effect; everything else
// is handed what it needs.
const owners: [string, RegExp, string[]][] = [
  ["console", /\bconsole\./, []],
  ["storage", /\b(localStorage|sessionStorage|indexedDB)\b/, ["app/App.tsx", "data/lifecycle.ts"]],
  ["event streams", /\bEventSource\(/, ["main.tsx"]],
  // React calls what an effect gives back when it ends. A browser may give something back where
  // there was nothing, as scrollIntoView does by now: only a body in braces keeps it out.
  ["an effect without a body", /\buse(Layout)?Effect\(\s*\(\) =>\s*[^{\s]/, []],
  ["requests", /\bfetch\(|\bXMLHttpRequest\b/, ["main.tsx", "plugins/loader.ts"]],
];

it.each(owners)("only its owners use %s", (_, effect, allowed) => {
  const users = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))
    .filter((f) => effect.test(readFileSync(join(root, f), "utf8")));
  expect(users.sort()).toEqual(allowed);
});
