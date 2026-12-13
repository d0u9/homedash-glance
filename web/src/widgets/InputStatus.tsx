import type { BindingResult } from "../binding/resolve";
import type { Catalog } from "../i18n/catalog";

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
