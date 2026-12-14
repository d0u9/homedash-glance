import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { DashboardSpec } from "../config/types";
import { Dashboard } from "../dashboard/Dashboard";
import type { DetailStore } from "../data/details";
import type { ConnectionStatus, Store } from "../data/store";
import { useDash, useServerNow } from "../data/useDash";
import type { Catalog } from "../i18n/catalog";
import type { Bootstrap } from "../plugins/loader";

// forRoute is the dashboard for the page's path: the configured route at
// /<name> (the server serves only those), or the main pages at /.
function forRoute(d: DashboardSpec, path: string): DashboardSpec {
  const route = path.replace(/^\//, "");
  return route ? { ...d, pages: d.routes?.[route]?.pages ?? [] } : d;
}

// notice is the line above the page: the connection's trouble first, then
// the plugins'.
export function notice(connection: ConnectionStatus, listFailed: boolean, text: Catalog): string {
  if (connection === "connecting") return text.reconnecting;
  if (connection === "closed") return text.disconnected;
  return listFailed ? text.pluginsFailed : "";
}

interface AppProps {
  store: Store;
  details: DetailStore;
  plugins: Bootstrap;
}

export function App({ store, details, plugins }: AppProps) {
  const state = useDash(store);
  useSyncExternalStore(details.subscribe, details.getVersion);
  const serverNow = useServerNow(state.clockOffsetMs);
  const { dashboard, client, sources } = state.config;
  const text = useMemo(() => plugins.catalog(client?.locale), [plugins, client?.locale]);
  const contracts = useMemo(
    () => Object.fromEntries(Object.entries(sources ?? {}).map(([id, s]) => [id, s.contract])),
    [sources],
  );
  useEffect(() => {
    if (dashboard?.title) document.title = dashboard.title;
  }, [dashboard?.title]);
  return (
    <main lang={text.locale}>
      <span className="connection">{notice(state.connection, plugins.listFailed, text)}</span>
      {state.revision === null || !dashboard ? (
        <p>{text.connecting}</p>
      ) : (
        <Dashboard
          registry={plugins.widgets}
          spec={forRoute(dashboard, location.pathname)}
          sources={state.sources}
          contracts={contracts}
          serverNow={serverNow}
          text={text}
          detail={details.read}
        />
      )}
    </main>
  );
}
