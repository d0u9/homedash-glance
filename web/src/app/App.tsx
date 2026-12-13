import { useMemo } from "react";
import { Dashboard } from "../dashboard/Dashboard";
import type { Store } from "../data/store";
import { useDash, useServerNow } from "../data/useDash";
import { catalogFor } from "../i18n/catalog";

export function App({ store }: { store: Store }) {
  const state = useDash(store);
  const serverNow = useServerNow(state.clockOffsetMs);
  const { dashboard, client, sources } = state.config;
  const text = catalogFor(client?.locale);
  const contracts = useMemo(
    () => Object.fromEntries(Object.entries(sources ?? {}).map(([id, s]) => [id, s.contract])),
    [sources],
  );
  const connection = { connecting: text.reconnecting, open: "", closed: text.disconnected };
  return (
    <main lang={text.locale}>
      <header>
        <h1>{dashboard?.title ?? "homedash-glance"}</h1>
        <span className="connection">{connection[state.connection]}</span>
      </header>
      {state.revision === null ? (
        <p>{text.connecting}</p>
      ) : (
        <Dashboard
          spec={dashboard ?? { columns: 12 }}
          sources={state.sources}
          contracts={contracts}
          serverNow={serverNow}
          text={text}
        />
      )}
    </main>
  );
}
