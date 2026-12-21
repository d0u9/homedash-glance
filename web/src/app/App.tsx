import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DashboardSpec, MarketsSpec } from "../config/types";
import { Dashboard, type Place } from "../dashboard/Dashboard";
import type { DetailStore } from "../data/details";
import type { SourceDTO } from "../data/protocol";
import type { ConnectionStatus, Store } from "../data/store";
import { useDash, useServerNow } from "../data/useDash";
import type { Catalog } from "../i18n/catalog";
import { InstrumentPage } from "../markets/InstrumentPage";
import { MarketsPage } from "../markets/MarketsPage";
import { useSwaps } from "../markets/swaps";
import type { Bootstrap } from "../plugins/loader";
import type { WidgetRegistry } from "../widgets/registry";
import "./phone.css";
import { usePhone } from "./phone";
import { type Route, useRoute } from "./route";
import type { Reading } from "./scroll";

// forRoute is the dashboard for the page's path: the configured route at
// /<name> (the server serves only those), or the main pages at /.
function forRoute(d: DashboardSpec, path: string): DashboardSpec {
  const route = path.replace(/^\//, "");
  return route ? { ...d, pages: d.routes?.[route]?.pages ?? [] } : d;
}

const localeKey = "homedash.locale";

// useLocale is the language picked on this browser, or the configured one.
function useLocale(configured: string | undefined): [string | undefined, (l: string) => void] {
  const [picked, setPicked] = useState(() => localStorage.getItem(localeKey));
  const pick = (l: string) => {
    localStorage.setItem(localeKey, l);
    setPicked(l);
  };
  return [picked ?? configured, pick];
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
  const text = useMemo(() => plugins.catalog(locale), [plugins, locale]);
  const route = useRoute();
  const phone = usePhone();
  const contracts = useMemo(
    () => Object.fromEntries(Object.entries(sources ?? {}).map(([id, s]) => [id, s.contract])),
    [sources],
  );
  const detailOf = (contract: string) =>
    Object.entries(served ?? {}).find(([, d]) => d.contract === contract)?.[0];
  useEffect(() => {
    if (dashboard?.title) document.title = dashboard.title;
  }, [dashboard?.title]);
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
        <Screen
          route={route}
          phone={phone}
          dashboard={forRoute(dashboard ?? { idle_return: 0 }, location.pathname)}
          markets={markets}
          registry={plugins.widgets}
          sources={state.sources}
          contracts={contracts}
          now={serverNow}
          text={text}
          detail={details.read}
          detailOf={detailOf}
          onLocale={setLocale}
        />
      )}
    </main>
  );
}

interface ScreenProps {
  route: Route;
  phone: boolean;
  dashboard: DashboardSpec;
  markets: MarketsSpec | undefined;
  registry: WidgetRegistry;
  sources: Readonly<Record<string, SourceDTO>>;
  contracts: Readonly<Record<string, string>>;
  now: number;
  text: Catalog;
  detail: DetailStore["read"];
  detailOf: (contract: string) => string | undefined;
  onLocale: (locale: string) => void;
}

// Screen is what the route points at.
function Screen({
  route,
  phone,
  dashboard,
  markets,
  registry,
  now,
  onLocale,
  ...shared
}: ScreenProps) {
  const swaps = useSwaps();
  const place = useRef<Place>({ page: { current: 0 }, reading: { current: null } }).current;
  // listPlace is where the reader left the markets list.
  const listPlace = useRef<Reading | null>(null);
  if (route.page === "markets")
    return (
      <MarketsPage
        place={listPlace}
        phone={phone}
        swaps={swaps}
        sources={shared.sources}
        contracts={shared.contracts}
        now={now}
        text={shared.text}
        onLocale={onLocale}
      />
    );
  if (route.page === "instrument")
    return (
      <InstrumentPage
        swaps={swaps}
        {...shared}
        id={route.id}
        view={route.view}
        limits={markets?.views}
        now={now}
        onLocale={onLocale}
      />
    );
  return (
    <Dashboard
      {...shared}
      registry={registry}
      spec={dashboard}
      serverNow={now}
      place={place}
      phone={phone}
    />
  );
}
