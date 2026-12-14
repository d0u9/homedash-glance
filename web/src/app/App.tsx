import { useMemo } from "react";
import { Dashboard } from "../dashboard/Dashboard";
import type { ConnectionStatus, Store } from "../data/store";
import { useDash, useServerNow } from "../data/useDash";
import type { Catalog } from "../i18n/catalog";
import type { Bootstrap } from "../plugins/loader";

// notice is the line above the page: the connection's trouble first, then
// the plugins'.
export function notice(connection: ConnectionStatus, listFailed: boolean, text: Catalog): string {
  if (connection === "connecting") return text.reconnecting;
  if (connection === "closed") return text.disconnected;
  return listFailed ? text.pluginsFailed : "";
}

export function App({ store, plugins }: { store: Store; plugins: Bootstrap }) {
  const state = useDash(store);
  const serverNow = useServerNow(state.clockOffsetMs);
  const { dashboard, client, sources } = state.config;
  const text = useMemo(() => plugins.catalog(client?.locale), [plugins, client?.locale]);
  const contracts = useMemo(
    () => Object.fromEntries(Object.entries(sources ?? {}).map(([id, s]) => [id, s.contract])),
    [sources],
  );
  return (
    <main lang={text.locale}>
      <header>
        <h1>{dashboard?.title ?? document.title}</h1>
        <span className="connection">{notice(state.connection, plugins.listFailed, text)}</span>
      </header>
      {state.revision === null || !dashboard ? (
        <p>{text.connecting}</p>
      ) : (
        <Dashboard
          registry={plugins.widgets}
          spec={dashboard}
          sources={state.sources}
          contracts={contracts}
          serverNow={serverNow}
          text={text}
        />
      )}
    </main>
  );
}
