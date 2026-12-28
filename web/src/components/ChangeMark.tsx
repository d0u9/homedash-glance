import type { Catalog } from "../i18n/catalog";
import type { Direction } from "../market/format";

// ChangeMark is the sign of a change: a triangle that points the way the price went, so that
// a rise and a fall differ in shape and not in colour alone.
export function ChangeMark({ way, text }: { way: Direction; text: Catalog }) {
  return (
    <svg className="chg-mark" viewBox="0 0 8 7" role="img" aria-label={text.quote.ways[way]}>
      <path d={way === "up" ? "M4 0l4 7H0z" : "M4 7L0 0h8z"} fill="currentColor" />
    </svg>
  );
}
