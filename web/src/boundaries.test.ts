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

it("only a chart renderer imports a chart library", () => {
  const bad = imports(".").filter(
    (i) => i.from === "lightweight-charts" && !i.file.startsWith("chart/renderers/lightweight/"),
  );
  expect(bad).toEqual([]);
});

it("views compute and describe: no fetching, no store, no renderer, no other view", () => {
  const allowed = /^(\.\/(parts|types)|\.\.\/(market\/\w+|chart\/types|kinds\/\w+|i18n\/catalog))$/;
  const bad = imports("views").filter(
    (i) => i.file !== "views/registry.ts" && !allowed.test(i.from),
  );
  expect(bad).toEqual([]);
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
  ["requests", /\bfetch\(|\bXMLHttpRequest\b/, ["main.tsx", "plugins/loader.ts"]],
];

it.each(owners)("only its owners use %s", (_, effect, allowed) => {
  const users = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))
    .filter((f) => effect.test(readFileSync(join(root, f), "utf8")));
  expect(users.sort()).toEqual(allowed);
});
