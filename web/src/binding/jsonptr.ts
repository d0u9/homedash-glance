// RFC 6901 JSON Pointer over parsed JSON. Go has the same implementation;
// both run testdata/pointer/vectors.json.

export type Pointer = readonly string[];

export function parsePointer(s: string): Pointer | null {
  if (s === "") return [];
  if (!s.startsWith("/")) return null;
  const tokens: string[] = [];
  for (const part of s.slice(1).split("/")) {
    if (/~(?![01])/.test(part)) return null;
    tokens.push(part.replaceAll("~1", "/").replaceAll("~0", "~"));
  }
  return tokens;
}

const hasOwn = (o: object, k: string) => Object.hasOwn(o, k);

// getPointer resolves p in doc. Only own properties count, so "/constructor"
// is not found.
export function getPointer(doc: unknown, p: Pointer): { found: boolean; value?: unknown } {
  let cur: unknown = doc;
  for (const tok of p) {
    if (Array.isArray(cur)) {
      if (!/^(0|[1-9][0-9]*)$/.test(tok) || Number(tok) >= cur.length) return { found: false };
      cur = cur[Number(tok)];
    } else if (cur !== null && typeof cur === "object" && hasOwn(cur, tok)) {
      cur = (cur as Record<string, unknown>)[tok];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: cur };
}
