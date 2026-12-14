import type { BindingSpec, TransformSpec } from "../config/types";
import { type Freshness, freshness } from "../data/freshness";
import type { SourceDTO } from "../data/protocol";
import { getPointer, parsePointer } from "./jsonptr";

export type BindingIssue = "missing" | "invalid" | "acquisition";

export interface BindingResult {
  hasValue: boolean;
  value?: unknown;
  freshness: Freshness;
  issue?: BindingIssue;
  observedAt?: string;
  receivedAt?: string; // when this server took the sample in
}

// resolveBinding is the one rule that turns a source's state into a widget
// input (architecture §12). Widgets never inspect source data themselves.
export function resolveBinding(
  spec: BindingSpec,
  src: SourceDTO | undefined,
  serverNowMs: number,
): BindingResult {
  if (!src) return { hasValue: false, freshness: "empty", issue: "missing" };
  const f = freshness(src, serverNowMs);
  const acquisition: BindingIssue | undefined = src.error ? "acquisition" : undefined;
  if (!src.sample) return { hasValue: false, freshness: f, issue: acquisition };

  const ptr = parsePointer(spec.path ?? "");
  if (!ptr) return { hasValue: false, freshness: f, issue: "invalid" };
  const got = getPointer(src.sample.data, ptr);
  if (!got.found) return { hasValue: false, freshness: f, issue: "missing" };

  const value = applyTransforms(got.value, spec.transforms ?? []);
  if (value === INVALID) return { hasValue: false, freshness: f, issue: "invalid" };
  return {
    hasValue: true,
    value,
    freshness: f,
    issue: acquisition,
    observedAt: observedAt(spec, src),
    receivedAt: src.sample.received_at,
  };
}

function observedAt(spec: BindingSpec, src: SourceDTO): string | undefined {
  if (spec.observed_at_path !== undefined) {
    const p = parsePointer(spec.observed_at_path);
    const got = p ? getPointer(src.sample?.data, p) : { found: false };
    return got.found && typeof got.value === "string" ? got.value : undefined;
  }
  return src.sample?.observed_at;
}

const INVALID = Symbol("invalid");
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

// toNumber accepts JSON numbers as they are and strings only when they are
// strictly decimal and finite; never Number() on arbitrary input.
export function toNumber(v: unknown): number | typeof INVALID {
  if (typeof v === "number") return Number.isFinite(v) ? v : INVALID;
  if (typeof v !== "string") return INVALID;
  const t = v.trim();
  if (!DECIMAL.test(t)) return INVALID;
  const n = Number(t);
  return Number.isFinite(n) ? n : INVALID;
}

function isTransform(t: unknown): t is TransformSpec {
  if (t === null || typeof t !== "object") return false;
  const o = t as Record<string, unknown>;
  if (o.type === "number") return true;
  if (o.type === "scale") return typeof o.factor === "number";
  if (o.type === "offset") return typeof o.value === "number";
  return false;
}

function applyTransforms(v: unknown, transforms: unknown[]): unknown {
  let cur = v;
  for (const t of transforms) {
    if (!isTransform(t)) return INVALID;
    const n = toNumber(cur);
    if (n === INVALID) return INVALID;
    cur = t.type === "scale" ? n * t.factor : t.type === "offset" ? n + t.value : n;
  }
  return cur;
}
