import { useEffect, useMemo } from "react";
import type { DashboardSpec } from "../config/types";
import { Dashboard } from "../dashboard/Dashboard";
import type { Store } from "../data/store";
import { useDash, useServerNow } from "../data/useDash";
import type { Bootstrap } from "../plugins/loader";

// forRoute is the dashboard for the page's path: the configured route at
// /<name> (the server serves only those), or the main pages at /.
function forRoute(d: DashboardSpec, path: string): DashboardSpec {
  const route = path.replace(/^\//, "");
  return route ? { ...d, pages: d.routes?.[route]?.pages ?? [] } : d;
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
          spec={forRoute(dashboard ?? { idle_return: 0 }, location.pathname)}
          sources={state.sources}
          contracts={contracts}
          serverNow={serverNow}
          text={text}
        />
      )}
    </main>
  );
}
