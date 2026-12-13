import { describe, expect, it } from "vitest";
import type { SourceDTO } from "../data/protocol";
import { resolveBinding, toNumber } from "./resolve";

const now = Date.parse("2026-12-13T12:00:00Z");
const src = (data: unknown, extra: Partial<SourceDTO> = {}): SourceDTO => ({
  sample: { data, received_at: "2026-12-13T11:59:00Z", observed_at: "2026-12-13T11:58:00Z" },
  error: null,
  ...extra,
});

describe("resolveBinding", () => {
  it("reads a value with transforms", () => {
    const r = resolveBinding(
      { source: "s", path: "/t", transforms: [{ type: "number" }, { type: "scale", factor: 10 }] },
      src({ t: "2.5" }),
      now,
    );
    expect(r).toMatchObject({ hasValue: true, value: 25, freshness: "fresh" });
    expect(r.observedAt).toBe("2026-12-13T11:58:00Z");
  });

  it("separates missing, invalid and legal null", () => {
    expect(resolveBinding({ source: "s", path: "/x" }, src({}), now).issue).toBe("missing");
    expect(resolveBinding({ source: "s", path: "/x" }, src({ x: null }), now)).toMatchObject({
      hasValue: true,
      value: null,
    });
    const bad = resolveBinding(
      { source: "s", path: "/x", transforms: [{ type: "number" }] },
      src({ x: "unavailable" }),
      now,
    );
    expect(bad.issue).toBe("invalid");
    expect(resolveBinding({ source: "s" }, undefined, now).issue).toBe("missing");
  });

  it("keeps the value and flags acquisition errors", () => {
    const err = { code: "timeout", message: "t", at: "2026-12-13T11:59:30Z" };
    const r = resolveBinding({ source: "s", path: "/x" }, src({ x: 1 }, { error: err }), now);
    expect(r).toMatchObject({ hasValue: true, value: 1, issue: "acquisition" });
    expect(resolveBinding({ source: "s" }, { sample: null, error: err }, now).issue).toBe(
      "acquisition",
    );
  });

  it("uses a per-field observed time", () => {
    const r = resolveBinding(
      { source: "s", path: "/v", observed_at_path: "/at" },
      src({ v: 1, at: "2026-12-13T10:00:00Z" }),
      now,
    );
    expect(r.observedAt).toBe("2026-12-13T10:00:00Z");
  });

  it("rejects unknown transforms", () => {
    expect(
      resolveBinding(
        { source: "s", path: "/x", transforms: [{ type: "round" }] },
        src({ x: 1 }),
        now,
      ).issue,
    ).toBe("invalid");
  });
});

describe("toNumber", () => {
  it.each([
    [1.5, 1.5],
    [" 2 ", 2],
    ["-3e2", -300],
    [".5", 0.5],
  ])("accepts %j", (v, want) => expect(toNumber(v)).toBe(want));
  it.each(["", "1,000", "0x10", "Infinity", "NaN", "1e999", true, null, {}])("rejects %j", (v) =>
    expect(typeof toNumber(v)).toBe("symbol"),
  );
});
