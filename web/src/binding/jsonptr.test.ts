import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { getPointer, parsePointer } from "./jsonptr";

interface Vectors {
  doc: unknown;
  cases: { ptr: string; found: boolean; value?: unknown }[];
  invalid: string[];
}

const v: Vectors = JSON.parse(
  readFileSync(new URL("../../../testdata/pointer/vectors.json", import.meta.url), "utf8"),
);

it.each(v.cases)("resolves $ptr", ({ ptr, found, value }) => {
  const p = parsePointer(ptr);
  expect(p).not.toBeNull();
  const got = getPointer(v.doc, p ?? []);
  expect(got.found).toBe(found);
  if (found) expect(got.value).toEqual(value);
});

it.each(v.invalid)("rejects %s", (s) => {
  expect(parsePointer(s)).toBeNull();
});
