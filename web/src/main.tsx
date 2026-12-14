import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { bootstrap } from "./plugins/loader";
import "./app/app.css";
import { Client } from "./data/client";
import { attachLifecycle } from "./data/lifecycle";
import { Store } from "./data/store";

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
  attachLifecycle(client, store);
  client.start();

  const root = document.getElementById("root");
  if (root) {
    createRoot(root).render(
      <StrictMode>
        <App plugins={plugins} store={store} />
      </StrictMode>,
    );
  }
}
void start();
