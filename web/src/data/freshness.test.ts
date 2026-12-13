import { expect, it } from "vitest";
import { freshness } from "./freshness";

it("derives freshness", () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  const s = (expires_at?: string) => ({
    sample: { data: 1, received_at: "2026-12-13T11:00:00Z", expires_at },
    error: null,
  });
  expect(freshness({ sample: null, error: null }, now)).toBe("empty");
  expect(freshness(s(), now)).toBe("fresh");
  expect(freshness(s("2026-12-13T12:00:01Z"), now)).toBe("fresh");
  expect(freshness(s("2026-12-13T12:00:00Z"), now)).toBe("stale");
});
