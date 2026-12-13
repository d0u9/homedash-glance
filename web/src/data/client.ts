import type { HeartbeatMsg, SnapshotMsg, UpdateMsg } from "./protocol";
import type { Store } from "./store";

// Connection rules (architecture §11.2): one reconnect mechanism, a
// heartbeat watchdog, and pause/resume driven by page lifecycle.

export interface EventSourceLike {
  addEventListener(type: string, listener: (e: MessageEvent) => void): void;
  close(): void;
}

export interface ClientDeps {
  store: Store;
  open: (url: string) => EventSourceLike;
  now: () => number;
  random: () => number; // [0, 1)
  reload: (buildId: string) => void; // the server runs a new build
}

const URL_EVENTS = "/api/v1/events";
const BACKOFF_MIN_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
const WATCHDOG_BEATS = 3;

// backoffMs is the delay before reconnect attempt n (0-based): exponential
// from 1 s to 30 s, with jitter in [50%, 100%].
export function backoffMs(attempt: number, random: number): number {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** attempt);
  return base * (0.5 + random / 2);
}

export class Client {
  private es: EventSourceLike | null = null;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private watchdog: ReturnType<typeof setTimeout> | undefined;
  private paused = false;
  private firstBuildId: string | null = null;

  constructor(private readonly deps: ClientDeps) {}

  start(): void {
    this.paused = false;
    this.connect();
  }

  // pause closes the stream and stops reconnecting (hidden or frozen page).
  pause(): void {
    this.paused = true;
    this.teardown();
    clearTimeout(this.retryTimer);
    this.deps.store.setConnection("closed");
  }

  // resumeNow reconnects at once, skipping backoff, unless a stream is open.
  resumeNow(): void {
    this.paused = false;
    if (this.es) return;
    clearTimeout(this.retryTimer);
    this.attempt = 0;
    this.connect();
  }

  get connected(): boolean {
    return this.es !== null;
  }

  private connect(): void {
    this.teardown();
    this.deps.store.setConnection("connecting");
    const es = this.deps.open(URL_EVENTS);
    this.es = es;
    es.addEventListener("snapshot", (e) => this.onSnapshot(JSON.parse(e.data) as SnapshotMsg));
    es.addEventListener("update", (e) => this.onUpdate(JSON.parse(e.data) as UpdateMsg));
    es.addEventListener("heartbeat", (e) => this.onHeartbeat(JSON.parse(e.data) as HeartbeatMsg));
    es.addEventListener("error", () => this.retry());
    this.armWatchdog();
  }

  private onSnapshot(msg: SnapshotMsg): void {
    if (this.firstBuildId === null) this.firstBuildId = msg.build_id;
    else if (msg.build_id !== this.firstBuildId) {
      this.deps.reload(msg.build_id);
      return;
    }
    this.attempt = 0;
    this.deps.store.applySnapshot(msg, this.deps.now());
    this.armWatchdog();
  }

  private onUpdate(msg: UpdateMsg): void {
    if (!this.deps.store.applyUpdate(msg, this.deps.now())) {
      this.retry();
      return;
    }
    this.armWatchdog();
  }

  private onHeartbeat(msg: HeartbeatMsg): void {
    this.deps.store.noteServerTime(msg.server_time, this.deps.now());
    this.armWatchdog();
  }

  // retry is the only reconnect path: close, then reconnect after backoff.
  private retry(): void {
    this.teardown();
    if (this.paused) return;
    this.deps.store.setConnection("connecting");
    clearTimeout(this.retryTimer);
    const delay = backoffMs(this.attempt, this.deps.random());
    this.attempt++;
    this.retryTimer = setTimeout(() => this.connect(), delay);
  }

  private armWatchdog(): void {
    clearTimeout(this.watchdog);
    const ms = WATCHDOG_BEATS * this.deps.store.getState().heartbeatSec * 1000;
    this.watchdog = setTimeout(() => this.retry(), ms);
  }

  private teardown(): void {
    clearTimeout(this.watchdog);
    this.es?.close();
    this.es = null;
  }
}
