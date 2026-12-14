import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { gridArea, placePage, type WidgetSize } from "./page";

const vectors: { cases: { sizes: WidgetSize[]; fits: boolean }[] } = JSON.parse(
  readFileSync(new URL("../../../testdata/page-fit/vectors.json", import.meta.url), "utf8"),
);

describe("placePage", () => {
  it.each(vectors.cases)("$sizes fits: $fits", ({ sizes, fits }) => {
    expect(placePage(sizes).every((s) => s !== null)).toBe(fits);
  });

  it("places halves side by side in landscape and stacked in portrait", () => {
    const [weather, calendar] = placePage(["large", "medium"]);
    expect(weather && gridArea(weather, false)).toBe("1 / 1 / span 2 / span 2");
    expect(calendar && gridArea(calendar, false)).toBe("1 / 3 / span 1 / span 2");
    expect(calendar && gridArea(calendar, true)).toBe("3 / 1 / span 1 / span 2");
  });
});
