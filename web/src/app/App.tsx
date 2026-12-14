import { useEffect, useMemo } from "react";
import { Dashboard } from "../dashboard/Dashboard";
import type { Store } from "../data/store";
import { useDash, useServerNow } from "../data/useDash";
import type { Bootstrap } from "../plugins/loader";

export function App({ store, plugins }: { store: Store; plugins: Bootstrap }) {
  const state = useDash(store);
  const serverNow = useServerNow(state.clockOffsetMs);
  const { dashboard, client, sources } = state.config;
  const text = useMemo(() => plugins.catalog(client?.locale), [plugins, client?.locale]);
  const contracts = useMemo(
    () => Object.fromEntries(Object.entries(sources ?? {}).map(([id, s]) => [id, s.contract])),
    [sources],
  );
  const connection = { connecting: text.reconnecting, open: "", closed: text.disconnected };
  useEffect(() => {
    if (dashboard?.title) document.title = dashboard.title;
  }, [dashboard?.title]);
  return (
    <main lang={text.locale}>
      <span className="connection">{connection[state.connection]}</span>
      {state.revision === null ? (
        <p>{text.connecting}</p>
      ) : (
        <Dashboard
          registry={plugins.widgets}
          spec={dashboard ?? { idle_return: 0 }}
          sources={state.sources}
          contracts={contracts}
          serverNow={serverNow}
          text={text}
        />
      )}
    </main>
  );
}
