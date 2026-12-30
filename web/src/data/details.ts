import type { DetailDTO, ErrorDTO, SampleDTO, SourceDTO } from "./protocol";

// DetailState is one detail resource as the browser has it: being fetched
// the first time, a sample, or the error that kept it out.
export type DetailState =
  | { status: "loading" }
  | { status: "ok"; sample: SampleDTO }
  | { status: "error"; error: ErrorDTO | null };

// detailURL is where the server answers a detail (architecture §4.5).
export function detailURL(name: string, key: string): string {
  return `/api/v1/details/${encodeURIComponent(name)}/${encodeURIComponent(key)}`;
}

// detailFor names the detail that serves a contract for the items of a source: the source's
// own, else the one that is for any.
export function detailFor(
  details: Readonly<Record<string, DetailDTO>>,
  contract: string,
  source?: string,
): string | undefined {
  const serving = Object.entries(details).filter(([, d]) => d.contract === contract);
  const own = serving.find(([, d]) => source !== undefined && d.source === source);
  return (own ?? serving.find(([, d]) => d.source === undefined))?.[0];
}

// retryMs is the longest wait before a failed request is tried again, for a
// detail that refreshes less often than that.
const retryMs = 60 * 60 * 1000;

interface Entry {
  state: DetailState;
  at: number; // when it was last requested
  failed: boolean; // whether that request failed
}

// DetailStore owns the details the page asked for. Widgets read them
// through the host's detail function, never by fetching. A read starts a
// request when the detail is missing or old, and keeps showing what it has.
export class DetailStore {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(
    private readonly get: (url: string) => Promise<Response>,
    private readonly now: () => number,
    // refreshMs is how long a detail is used before it is asked for again, as
    // configured; the server revalidates it against its own cache.
    private readonly refreshMs: (name: string) => number,
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // getVersion changes whenever any detail changes, for useSyncExternalStore.
  getVersion = (): number => this.version;

  read = (name: string, key: string): DetailState => {
    const id = detailURL(name, key);
    const e = this.entries.get(id);
    const refresh = this.refreshMs(name);
    if (!e || this.now() - e.at > (e.failed ? Math.min(refresh, retryMs) : refresh)) {
      const state: DetailState = e?.state ?? { status: "loading" };
      this.entries.set(id, { state, at: this.now(), failed: false });
      void this.load(id);
    }
    return this.entries.get(id)?.state ?? { status: "loading" };
  };

  private async load(id: string): Promise<void> {
    let state: DetailState;
    try {
      const body = (await (await this.get(id)).json()) as SourceDTO;
      state = body.sample
        ? { status: "ok", sample: body.sample }
        : { status: "error", error: body.error };
    } catch {
      state = { status: "error", error: null };
    }
    const prev = this.entries.get(id);
    const at = prev?.at ?? this.now();
    const failed = state.status === "error";
    // A failed refresh keeps the data it had.
    if (failed && prev?.state.status === "ok") {
      this.entries.set(id, { ...prev, failed });
      return;
    }
    this.entries.set(id, { state, at, failed });
    this.version++;
    for (const l of this.listeners) l();
  }
}
