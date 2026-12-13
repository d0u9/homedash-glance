import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backoffMs, Client, type EventSourceLike } from "./client";
import { Store } from "./store";

class FakeES implements EventSourceLike {
  closed = false;
  private readonly listeners = new Map<string, (e: MessageEvent) => void>();
  addEventListener(type: string, l: (e: MessageEvent) => void) {
    this.listeners.set(type, l);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: unknown = {}) {
    this.listeners.get(type)?.({ data: JSON.stringify(data) } as MessageEvent);
  }
}

const snapshot = (rev: number, build = "b1") => ({
  revision: rev,
  server_time: "2026-12-13T00:00:00Z",
  build_id: build,
  heartbeat: 1,
  config: {},
  sources: {},
});

function setup() {
  const opened: FakeES[] = [];
  const reload = vi.fn();
  const store = new Store();
  const client = new Client({
    store,
    open: () => {
      const es = new FakeES();
      opened.push(es);
      return es;
    },
    now: () => 0,
    random: () => 1, // jitter at 100%
    reload,
  });
  return { opened, reload, store, client };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Client", () => {
  it("reconnects with backoff after an error", () => {
    const { opened, client } = setup();
    client.start();
    opened[0]?.emit("error");
    expect(opened[0]?.closed).toBe(true);
    vi.advanceTimersByTime(999);
    expect(opened).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(opened).toHaveLength(2);
    opened[1]?.emit("error");
    vi.advanceTimersByTime(2000);
    expect(opened).toHaveLength(3);
  });

  it("reconnects when the watchdog sees no message for 3 heartbeats", () => {
    const { opened, client } = setup();
    client.start();
    opened[0]?.emit("snapshot", snapshot(1));
    vi.advanceTimersByTime(2_999);
    opened[0]?.emit("heartbeat", { server_time: "2026-12-13T00:00:03Z" });
    vi.advanceTimersByTime(2_999);
    expect(opened[0]?.closed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(opened[0]?.closed).toBe(true);
  });

  it("reconnects on a non-increasing revision", () => {
    const { opened, client } = setup();
    client.start();
    opened[0]?.emit("snapshot", snapshot(5));
    opened[0]?.emit("update", { revision: 5, server_time: "2026-12-13T00:00:00Z", sources: {} });
    expect(opened[0]?.closed).toBe(true);
  });

  it("reloads when the build changes", () => {
    const { opened, reload, client } = setup();
    client.start();
    opened[0]?.emit("snapshot", snapshot(1, "b1"));
    opened[0]?.emit("error");
    vi.advanceTimersByTime(1000);
    opened[1]?.emit("snapshot", snapshot(1, "b2"));
    expect(reload).toHaveBeenCalledOnce();
  });

  it("stays closed while paused and resumes at once", () => {
    const { opened, store, client } = setup();
    client.start();
    client.pause();
    expect(store.getState().connection).toBe("closed");
    vi.advanceTimersByTime(60_000);
    expect(opened).toHaveLength(1);
    client.resumeNow();
    expect(opened).toHaveLength(2);
  });
});

describe("backoffMs", () => {
  it("caps at 30 s and applies jitter", () => {
    expect(backoffMs(0, 0)).toBe(500);
    expect(backoffMs(10, 0.999_999)).toBeCloseTo(30_000, -1);
  });
});
