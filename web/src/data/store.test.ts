import { describe, expect, it } from "vitest";
import type { SnapshotMsg } from "./protocol";
import { Store } from "./store";

const snap: SnapshotMsg = {
  revision: 5,
  server_time: "2026-12-13T00:00:10Z",
  build_id: "b1",
  heartbeat: 15,
  config: {},
  sources: { a: { sample: null, error: null }, b: { sample: null, error: null } },
};

describe("Store", () => {
  it("replaces on snapshot and merges updates", () => {
    const s = new Store();
    s.applySnapshot(snap, Date.parse("2026-12-13T00:00:00Z"));
    expect(s.getState().clockOffsetMs).toBe(10_000);
    const sample = { data: 1, received_at: "2026-12-13T00:00:11Z" };
    const ok = s.applyUpdate(
      { revision: 6, server_time: snap.server_time, sources: { a: { sample, error: null } } },
      0,
    );
    expect(ok).toBe(true);
    expect(s.getState().sources.a?.sample).toEqual(sample);
    expect(s.getState().sources.b).toEqual({ sample: null, error: null });
  });

  it("rejects a non-increasing revision", () => {
    const s = new Store();
    s.applySnapshot(snap, 0);
    expect(s.applyUpdate({ revision: 5, server_time: snap.server_time, sources: {} }, 0)).toBe(
      false,
    );
    expect(s.getState().revision).toBe(5);
  });

  it("notifies listeners with a new state object", () => {
    const s = new Store();
    const before = s.getState();
    let calls = 0;
    s.subscribe(() => calls++);
    s.setConnection("open");
    expect(calls).toBe(1);
    expect(s.getState()).not.toBe(before);
  });
});
