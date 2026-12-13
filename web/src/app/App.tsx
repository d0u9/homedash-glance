import { Dashboard } from "../dashboard/Dashboard";
import type { Store } from "../data/store";
import { useDash, useServerNow } from "../data/useDash";

const CONNECTION_TEXT = { connecting: "Reconnecting…", open: "", closed: "Disconnected" } as const;

export function App({ store }: { store: Store }) {
  const state = useDash(store);
  const serverNow = useServerNow(state.clockOffsetMs);
  const dashboard = state.config.dashboard;
  return (
    <main>
      <header>
        <h1>{dashboard?.title ?? "homedash-glance"}</h1>
        <span className="connection">{CONNECTION_TEXT[state.connection]}</span>
      </header>
      {state.revision === null ? (
        <p>Connecting…</p>
      ) : (
        <Dashboard
          spec={dashboard ?? { columns: 12 }}
          sources={state.sources}
          serverNow={serverNow}
        />
      )}
    </main>
  );
}
