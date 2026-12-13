import type { Client } from "./client";
import type { Store } from "./store";

const DEFAULT_HIDDEN_DISCONNECT_S = 300;
export const KEEP_CONNECTED_KEY = "homedash.keepConnected";

// attachLifecycle drives the client from page state, never from the user
// agent (architecture §11.2). It returns a function that detaches it.
export function attachLifecycle(client: Client, store: Store): () => void {
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
  const keepConnected = () => localStorage.getItem(KEEP_CONNECTED_KEY) === "true";

  const onVisibility = () => {
    clearTimeout(hiddenTimer);
    if (document.visibilityState === "visible") {
      client.resumeNow();
      return;
    }
    if (keepConnected()) return;
    const s = store.getState().config.client?.hidden_disconnect ?? DEFAULT_HIDDEN_DISCONNECT_S;
    hiddenTimer = setTimeout(() => client.pause(), s * 1000);
  };
  const onFreeze = () => client.pause();
  const onResume = () => client.resumeNow();
  const onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) client.resumeNow();
  };

  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("freeze", onFreeze);
  document.addEventListener("resume", onResume);
  window.addEventListener("online", onResume);
  window.addEventListener("pageshow", onPageShow);
  return () => {
    clearTimeout(hiddenTimer);
    document.removeEventListener("visibilitychange", onVisibility);
    document.removeEventListener("freeze", onFreeze);
    document.removeEventListener("resume", onResume);
    window.removeEventListener("online", onResume);
    window.removeEventListener("pageshow", onPageShow);
  };
}
