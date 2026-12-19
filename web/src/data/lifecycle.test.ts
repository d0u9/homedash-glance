import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "./client";
import { attachLifecycle, KEEP_CONNECTED_KEY, reloadOnce } from "./lifecycle";
import { Store } from "./store";

const page = () => Object.assign(new EventTarget(), { visibilityState: "visible" });
let doc: ReturnType<typeof page>;
let win: EventTarget;
let saved: Map<string, string>;

beforeEach(() => {
  vi.useFakeTimers();
  doc = page();
  win = new EventTarget();
  saved = new Map();
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null });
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

// setup attaches to a page that has its first snapshot, unless
// hiddenDisconnect is null.
function setup(hiddenDisconnect: number | null = 300) {
  const store = new Store();
  if (hiddenDisconnect !== null) store.applySnapshot(snapshot(hiddenDisconnect), 0);
  // The stream never sends, so retry and watchdog stay out of the way.
  const open = vi.fn(() => ({ addEventListener: () => {}, close: () => {} }));
  const client = new Client({ store, open, now: () => 0, random: () => 1, reload: () => {} });
  const pause = vi.spyOn(client, "pause");
  const resume = vi.spyOn(client, "resumeNow");
  const detach = attachLifecycle(client, store);
  return { store, client, pause, resume, detach };
}

function show(state: "visible" | "hidden") {
  doc.visibilityState = state;
  doc.dispatchEvent(new Event("visibilitychange"));
}
const pageshow = (persisted: boolean) =>
  win.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));

describe("attachLifecycle", () => {
  it.each([
    [10, 10_000],
    [300, 300_000],
  ])("disconnects a hidden page after hidden_disconnect %s", (seconds, ms) => {
    const { pause } = setup(seconds);
    show("hidden");
    vi.advanceTimersByTime(ms - 1);
    expect(pause).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(pause).toHaveBeenCalledOnce();
  });

  it("cancels the disconnect and resumes when visible again", () => {
    const { pause, resume } = setup(10);
    show("hidden");
    show("visible");
    expect(resume).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(10_000);
    expect(pause).not.toHaveBeenCalled();
  });

  it("stays connected while hidden when the device says so", () => {
    saved.set(KEEP_CONNECTED_KEY, "true");
    const { pause } = setup(10);
    show("hidden");
    vi.advanceTimersByTime(10_000);
    expect(pause).not.toHaveBeenCalled();
  });
});

describe("attachLifecycle reconnects", () => {
  it("closes on freeze and reconnects on resume", () => {
    const { client } = setup();
    client.start();
    doc.dispatchEvent(new Event("freeze"));
    expect(client.connected).toBe(false);
    doc.dispatchEvent(new Event("resume"));
    expect(client.connected).toBe(true);
  });

  it("reconnects on pageshow only from the back/forward cache", () => {
    const { resume } = setup();
    pageshow(false);
    expect(resume).not.toHaveBeenCalled();
    pageshow(true);
    expect(resume).toHaveBeenCalledOnce();
  });

  it("disconnects again after reconnecting while hidden", () => {
    const { client, pause } = setup(10);
    show("hidden");
    vi.advanceTimersByTime(10_000);
    win.dispatchEvent(new Event("online"));
    expect(client.connected).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(pause).toHaveBeenCalledTimes(2);
    expect(client.connected).toBe(false);
  });

  it("disconnects a page opened in a background tab", () => {
    doc.visibilityState = "hidden";
    const { pause } = setup(10);
    vi.advanceTimersByTime(10_000);
    expect(pause).toHaveBeenCalledOnce();
  });

  it("does nothing once detached", () => {
    const { pause, resume, detach } = setup(10);
    show("hidden");
    detach();
    show("visible");
    win.dispatchEvent(new Event("online"));
    pageshow(true);
    doc.dispatchEvent(new Event("freeze"));
    doc.dispatchEvent(new Event("resume"));
    vi.advanceTimersByTime(10_000);
    expect(pause).not.toHaveBeenCalled();
    expect(resume).not.toHaveBeenCalled();
  });
});

describe("attachLifecycle before the first snapshot", () => {
  it("disconnects a page hidden before its first snapshot, by the snapshot's limit", () => {
    doc.visibilityState = "hidden";
    const { store, pause } = setup(null);
    vi.advanceTimersByTime(200_000);
    expect(pause).not.toHaveBeenCalled();
    store.applySnapshot(snapshot(10), 0);
    vi.advanceTimersByTime(9_999);
    store.noteServerTime("2026-12-13T00:00:09Z", 0); // other changes do not restart it
    vi.advanceTimersByTime(1);
    expect(pause).toHaveBeenCalledOnce();
  });

  it("gives up on a page hidden before a snapshot that never comes", () => {
    doc.visibilityState = "hidden";
    const { pause } = setup(null);
    vi.advanceTimersByTime(299_999);
    expect(pause).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(pause).toHaveBeenCalledOnce();
  });
});

it("reloads once per build", () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
  reloadOnce("b2");
  reloadOnce("b2");
  expect(reload).toHaveBeenCalledOnce();
  reloadOnce("b3");
  expect(reload).toHaveBeenCalledTimes(2);
});
