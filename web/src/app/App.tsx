import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { LanguageSwitch } from "../components/LanguageSwitch";
import type { DashboardSpec } from "../config/types";
import { Dashboard } from "../dashboard/Dashboard";
import type { DetailStore } from "../data/details";
import type { ConnectionStatus, Store } from "../data/store";
import { useDash, useServerNow } from "../data/useDash";
import { type Catalog, nameOf } from "../i18n/catalog";
import type { Bootstrap } from "../plugins/loader";
import { MarketsSite } from "../widgets/markets";
import "./phone.css";
import { usePhone } from "./phone";

// forRoute is the dashboard for the page's path: the configured route at
// /<name> (the server serves only those), or the main pages at /.
function forRoute(d: DashboardSpec, path: string): DashboardSpec {
  const route = path.replace(/^\//, "");
  return route ? { ...d, pages: d.routes?.[route]?.pages ?? [] } : d;
}

const localeKey = "homedash.locale";

// localeOf is the page's language: the one picked on this browser, else the configured one,
// else the browser's own.
export const localeOf = (picked: string | null, configured: string | undefined, own: string) =>
  picked ?? configured ?? own;

// titleOf is the browser tab's title in the page's language; undefined leaves the one it has.
export const titleOf = (title: string | undefined, text: Catalog) =>
  title ? nameOf(title, text) : undefined;

// useLocale is the page's language and what picks another, which this browser keeps.
function useLocale(configured: string | undefined): [string, (l: string) => void] {
  const [picked, setPicked] = useState(() => localStorage.getItem(localeKey));
  const pick = (l: string) => {
    localStorage.setItem(localeKey, l);
    setPicked(l);
  };
  return [localeOf(picked, configured, navigator.language), pick];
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
  const { dashboard, client, sources, markets, details: served } = state.config;
  const [locale, setLocale] = useLocale(client?.locale);
  const text = useMemo(
    () => plugins.catalog(locale, client?.translations),
    [plugins, locale, client?.translations],
  );
  const phone = usePhone();
  const contracts = useMemo(
    () => Object.fromEntries(Object.entries(sources ?? {}).map(([id, s]) => [id, s.contract])),
    [sources],
  );
  const detailOf = (contract: string) =>
    Object.entries(served ?? {}).find(([, d]) => d.contract === contract)?.[0];
  const title = titleOf(dashboard?.title, text);
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
  return (
    <main
      lang={text.locale}
      data-up={client?.up_color ?? "green"}
      className={phone ? "phone" : undefined}
    >
      <span className="connection">{notice(state.connection, plugins.listFailed, text)}</span>
      {state.revision === null ? (
        <p>{text.connecting}</p>
      ) : (
        <MarketsSite.Provider value={markets?.url}>
          <Dashboard
            phone={phone}
            spec={forRoute(dashboard ?? { idle_return: 0 }, location.pathname)}
            registry={plugins.widgets}
            sources={state.sources}
            contracts={contracts}
            serverNow={serverNow}
            text={text}
            detail={details.read}
            detailOf={detailOf}
            language={<LanguageSwitch locale={text.locale} onPick={setLocale} />}
          />
        </MarketsSite.Provider>
      )}
    </main>
  );
}
