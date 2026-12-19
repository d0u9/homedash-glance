import type { Client } from "./client";
import type { Store } from "./store";

export const KEEP_CONNECTED_KEY = "homedash.keepConnected";

// FIRST_SNAPSHOT_S is how long a hidden page waits for its first snapshot,
// which brings hidden_disconnect; without one the server is not there.
const FIRST_SNAPSHOT_S = 300;

const RELOADED_KEY = "homedash.reloadedFor";

// reloadOnce reloads after a server upgrade, at most once per build, so a
// page that still sees a mismatch cannot loop.
export function reloadOnce(buildId: string): void {
  if (sessionStorage.getItem(RELOADED_KEY) === buildId) return;
  sessionStorage.setItem(RELOADED_KEY, buildId);
  location.reload();
}

// attachLifecycle drives the client from page state, never from the user
// agent (architecture §11.2). It returns a function that detaches it.
export function attachLifecycle(client: Client, store: Store): () => void {
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
  const limit = () => store.getState().config.client?.hidden_disconnect;
  const keepConnected = () => localStorage.getItem(KEEP_CONNECTED_KEY) === "true";

  // Every reconnect goes through here, so a page that reconnects while hidden
  // (online, resume) or opens in a background tab still disconnects later.
  const armHidden = () => {
    clearTimeout(hiddenTimer);
    if (document.visibilityState === "visible" || keepConnected()) return;
    const s = limit() ?? FIRST_SNAPSHOT_S;
    hiddenTimer = setTimeout(() => client.pause(), s * 1000);
  };
  // The first snapshot brings the limit, perhaps to a page already hidden.
  let armedWith = limit();
  const onConfig = () => {
    if (limit() === armedWith) return;
    armedWith = limit();
    armHidden();
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") client.resumeNow();
    armHidden();
  };
  const onFreeze = () => client.pause();
  const onResume = () => {
    client.resumeNow();
    armHidden();
  };
  const onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) onResume();
  };

  armHidden();
  const unsubscribe = store.subscribe(onConfig);
  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("freeze", onFreeze);
  document.addEventListener("resume", onResume);
  window.addEventListener("online", onResume);
  window.addEventListener("pageshow", onPageShow);
  return () => {
    clearTimeout(hiddenTimer);
    unsubscribe();
    document.removeEventListener("visibilitychange", onVisibility);
    document.removeEventListener("freeze", onFreeze);
    document.removeEventListener("resume", onResume);
    window.removeEventListener("online", onResume);
    window.removeEventListener("pageshow", onPageShow);
  };
}
