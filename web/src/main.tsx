import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { Client } from "./data/client";
import { DetailStore } from "./data/details";
import { attachLifecycle, reloadOnce } from "./data/lifecycle";
import { Store } from "./data/store";
import { bootstrap } from "./plugins/loader";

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
