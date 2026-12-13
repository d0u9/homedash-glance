import type { SourceDTO } from "./protocol";

export type Freshness = "empty" | "fresh" | "stale";

// freshness is derived, never stored: empty without a sample, stale once
// expires_at has passed on the server's clock.
export function freshness(src: SourceDTO, serverNowMs: number): Freshness {
  if (!src.sample) return "empty";
  const exp = src.sample.expires_at;
  if (exp !== undefined && Date.parse(exp) <= serverNowMs) return "stale";
  return "fresh";
}
