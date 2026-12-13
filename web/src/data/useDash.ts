import { useEffect, useState, useSyncExternalStore } from "react";
import type { DashState, Store } from "./store";

export function useDash(store: Store): DashState {
  return useSyncExternalStore(store.subscribe, store.getState);
}

// useServerNow re-renders every period with the current server time, so
// freshness changes show without new messages.
export function useServerNow(clockOffsetMs: number, periodMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), periodMs);
    return () => clearInterval(id);
  }, [periodMs]);
  return now + clockOffsetMs;
}
