import type { PublicConfig, SnapshotMsg, SourceDTO, UpdateMsg } from "./protocol";

export type ConnectionStatus = "connecting" | "open" | "closed";

// DashState is immutable: every change makes a new object, so React can
// compare by identity.
export interface DashState {
  readonly connection: ConnectionStatus;
  readonly revision: number | null; // null until the first snapshot
  readonly buildId: string | null;
  readonly heartbeatSec: number;
  readonly clockOffsetMs: number; // server time minus local time
  readonly config: PublicConfig;
  readonly sources: Readonly<Record<string, SourceDTO>>;
}

const initial: DashState = {
  connection: "connecting",
  revision: null,
  buildId: null,
  heartbeatSec: 15,
  clockOffsetMs: 0,
  config: {},
  sources: {},
};

// Store owns client state. Only the connection client writes it.
export class Store {
  private state = initial;
  private readonly listeners = new Set<() => void>();

  getState = (): DashState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  setConnection(connection: ConnectionStatus): void {
    if (connection !== this.state.connection) this.set({ ...this.state, connection });
  }

  // applySnapshot replaces all state and starts a new sync cycle.
  applySnapshot(msg: SnapshotMsg, now: number): void {
    this.set({
      connection: "open",
      revision: msg.revision,
      buildId: msg.build_id,
      heartbeatSec: msg.heartbeat,
      clockOffsetMs: Date.parse(msg.server_time) - now,
      config: msg.config,
      sources: msg.sources,
    });
  }

  // applyUpdate merges changed sources. It returns false when the revision
  // does not increase, and the caller must reconnect.
  applyUpdate(msg: UpdateMsg, now: number): boolean {
    const rev = this.state.revision;
    if (rev === null || msg.revision <= rev) return false;
    this.set({
      ...this.state,
      revision: msg.revision,
      clockOffsetMs: Date.parse(msg.server_time) - now,
      sources: { ...this.state.sources, ...msg.sources },
    });
    return true;
  }

  noteServerTime(serverTime: string, now: number): void {
    this.set({ ...this.state, clockOffsetMs: Date.parse(serverTime) - now });
  }

  private set(next: DashState): void {
    this.state = next;
    for (const l of this.listeners) l();
  }
}
