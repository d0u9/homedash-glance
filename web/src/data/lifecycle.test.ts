import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Client } from "./client";
import { attachLifecycle, KEEP_CONNECTED_KEY } from "./lifecycle";
import { Store } from "./store";

let doc: EventTarget & { visibilityState: string };
let stored: Record<string, string>;

beforeEach(() => {
  vi.useFakeTimers();
  stored = {};
  doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("localStorage", { getItem: (k: string) => stored[k] ?? null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const snapshot = (hiddenDisconnect: number) => ({
  revision: 1,
  server_time: "2026-12-13T00:00:00Z",
  build_id: "b1",
  heartbeat: 1,
  config: { client: { hidden_disconnect: hiddenDisconnect } },
  sources: {},
});

function setup() {
  const store = new Store();
  // The stream never sends, so retry and watchdog stay out of the way.
  const open = () => ({ addEventListener: () => {}, close: () => {} });
  const client = new Client({ store, open, now: () => 0, random: () => 1, reload: () => {} });
  const pause = vi.spyOn(client, "pause");
  attachLifecycle(client, store);
  return { store, pause };
}

function show(state: "visible" | "hidden") {
  doc.visibilityState = state;
  doc.dispatchEvent(new Event("visibilitychange"));
}

it("disconnects a hidden page after hidden_disconnect, unless it is shown again", () => {
  const { store, pause } = setup();
  store.applySnapshot(snapshot(10), 0);
  show("hidden");
  vi.advanceTimersByTime(9_999);
  show("visible");
  vi.advanceTimersByTime(60_000);
  expect(pause).not.toHaveBeenCalled();
  show("hidden");
  vi.advanceTimersByTime(10_000);
  expect(pause).toHaveBeenCalledOnce();
});

it("gives up on a hidden page whose first snapshot never comes", () => {
  const { pause } = setup();
  show("hidden");
  vi.advanceTimersByTime(299_999);
  expect(pause).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(pause).toHaveBeenCalledOnce();
});

it("stays connected when this browser asks for it", () => {
  stored[KEEP_CONNECTED_KEY] = "true";
  const { store, pause } = setup();
  store.applySnapshot(snapshot(10), 0);
  show("hidden");
  vi.advanceTimersByTime(600_000);
  expect(pause).not.toHaveBeenCalled();
});
