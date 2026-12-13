import type { BindingResult } from "../binding/resolve";

const ISSUE_TEXT = {
  missing: "no such field",
  invalid: "invalid value",
  acquisition: "update failed",
} as const;

// InputStatus is the shared marker for a binding's freshness and issue.
export function InputStatus({ input }: { input: BindingResult }) {
  if (input.freshness === "empty" && !input.issue)
    return <span className="status">no data yet</span>;
  const parts: string[] = [];
  if (input.freshness === "stale") parts.push("stale");
  if (input.issue) parts.push(ISSUE_TEXT[input.issue]);
  return parts.length ? (
    <span className={`status ${input.issue ?? ""}`}>{parts.join(" · ")}</span>
  ) : null;
}
