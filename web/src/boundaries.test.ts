import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = new URL(".", import.meta.url).pathname;

// owners are the only files that may use a browser effect; everything else
// is handed what it needs.
const owners: [string, RegExp, string[]][] = [
  ["console", /\bconsole\./, []],
  ["storage", /\b(localStorage|sessionStorage|indexedDB)\b/, ["data/lifecycle.ts", "main.tsx"]],
  ["event streams", /\bEventSource\(/, ["main.tsx"]],
  ["requests", /\bfetch\(|\bXMLHttpRequest\b/, []],
];

it.each(owners)("only its owners use %s", (_, effect, allowed) => {
  const users = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))
    .filter((f) => effect.test(readFileSync(join(root, f), "utf8")));
  expect(users.sort()).toEqual(allowed);
});
