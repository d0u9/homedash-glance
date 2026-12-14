import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  cells,
  cellsOf,
  firstFree,
  gridArea,
  page,
  placePage,
  type WidgetSize,
  widgetSizes,
} from "./page";

const vectors: { cases: { sizes: WidgetSize[]; fits: boolean }[] } = JSON.parse(
  readFileSync(new URL("../../../testdata/page-fit/vectors.json", import.meta.url), "utf8"),
);

describe("placePage", () => {
  it.each(vectors.cases)("$sizes fits: $fits", ({ sizes, fits }) => {
    expect(placePage(sizes).every((s) => s !== null)).toBe(fits);
  });

  // The Go side checks only the cell count. This walks every state the
  // placement can reach and shows that a size fits whenever enough cells
  // are free, so the two agree for any order.
  it("fits any widget whose cells are free", () => {
    const capacity = page.w * page.h;
    const seen = new Set<string>();
    const walk = (used: Set<string>) => {
      const key = [...used].sort().join(" ");
      if (seen.has(key)) return;
      seen.add(key);
      for (const size of widgetSizes) {
        const free = firstFree(size, used);
        if (!free) {
          expect(capacity - used.size).toBeLessThan(cells(size));
          continue;
        }
        walk(new Set([...used, ...cellsOf(free)]));
      }
    };
    walk(new Set());
    expect(seen.size).toBeGreaterThan(1);
  });

  it("fills left to right, then down", () => {
    const [a, b, c] = placePage(["large", "large", "medium"]);
    expect(a && gridArea(a)).toBe("1 / 1 / span 2 / span 2");
    expect(b && gridArea(b)).toBe("1 / 3 / span 2 / span 2");
    expect(c && gridArea(c)).toBe("3 / 1 / span 1 / span 2");
  });
});
