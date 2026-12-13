import type { Catalog } from "./catalog";

export const en: Catalog = {
  locale: "en",
  connection: { connecting: "Connecting…", open: "Connected", closed: "Disconnected" },
  stream: "revision {revision} · build {build}",
  noSources: "No sources configured.",
  noData: "No data yet.",
  received: "received {at}",
  freshness: { empty: "empty", fresh: "fresh", stale: "stale" },
};
