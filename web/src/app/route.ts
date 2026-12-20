import { useSyncExternalStore } from "react";

// Route is where the hash points: the dashboard, the list of instruments,
// or one instrument's page with a view, null for the default one.
export type Route =
  | { page: "dashboard" }
  | { page: "markets" }
  | { page: "instrument"; id: string; view: string | null };

export const dashboardHref = "#/";
export const marketsHref = "#/markets";

// parseRoute reads a hash such as #/markets/aaa/elder. Anything it does not
// know is the dashboard.
export function parseRoute(hash: string): Route {
  if (hash === marketsHref) return { page: "markets" };
  const m = /^#\/markets\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/.exec(hash);
  return m?.[1] ? { page: "instrument", id: m[1], view: m[2] ?? null } : { page: "dashboard" };
}

export function instrumentHref(id: string, view?: string): string {
  return `#/markets/${id}${view ? `/${view}` : ""}`;
}

const subscribe = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => location.hash));
}
