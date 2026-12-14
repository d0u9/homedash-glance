import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { Client } from "./data/client";
import { DetailStore } from "./data/details";
import { attachLifecycle } from "./data/lifecycle";
import { Store } from "./data/store";
import { bootstrap } from "./plugins/loader";

const RELOADED_KEY = "homedash.reloadedFor";

// reloadOnce reloads after a server upgrade, at most once per build, so a
// page that still sees a mismatch cannot loop.
function reloadOnce(buildId: string) {
  if (sessionStorage.getItem(RELOADED_KEY) === buildId) return;
  sessionStorage.setItem(RELOADED_KEY, buildId);
  location.reload();
}

async function start() {
  const plugins = await bootstrap();
  const store = new Store();
  const client = new Client({
    store,
    open: (url) => new EventSource(url),
    now: Date.now,
    random: Math.random,
    reload: reloadOnce,
  });
  const details = new DetailStore(
    (url) => fetch(url, { headers: { Accept: "application/json" } }),
    Date.now,
    // Only a configured detail is read, so its refresh is known by then.
    (name) => (store.getState().config.details?.[name]?.refresh ?? Infinity) * 1000,
  );
  attachLifecycle(client, store);
  client.start();

  const root = document.getElementById("root");
  if (root) {
    createRoot(root).render(
      <StrictMode>
        <App plugins={plugins} store={store} details={details} />
      </StrictMode>,
    );
  }
}
void start();
