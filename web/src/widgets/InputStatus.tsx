import type { BindingResult } from "../binding/resolve";
import { type Catalog, fill } from "../i18n/catalog";
import { ago } from "../i18n/time";

// InputStatus is the shared marker for a binding's freshness and issue.
export function InputStatus({ input, text }: { input: BindingResult; text: Catalog }) {
  if (input.freshness === "empty" && !input.issue)
    return <span className="status">{text.status.noData}</span>;
  const parts: string[] = [];
  if (input.freshness === "stale") parts.push(text.status.stale);
  if (input.issue) parts.push(text.status[input.issue]);
  return parts.length ? (
    <span className={`status ${input.issue ?? ""}`}>{parts.join(" · ")}</span>
  ) : null;
}

// Updated says how long ago the input's data was observed, or taken in
// when the producer does not say, at the card's top right.
export function Updated({
  input,
  now,
  text,
}: {
  input: BindingResult;
  now: number;
  text: Catalog;
}) {
  const at = input.observedAt ?? input.receivedAt;
  if (!at) return null;
  const fresh = now - Date.parse(at) < 60_000;
  const label = fresh
    ? text.status.justUpdated
    : fill(text.status.updated, { t: ago(at, now, text.locale) });
  return <span className="card-corner">{label}</span>;
}
