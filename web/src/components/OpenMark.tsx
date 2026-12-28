import type { Catalog } from "../i18n/catalog";

// OpenMark is the dot before an instrument: full while its market is open, a ring while it
// is closed.
export function OpenMark({ open, text }: { open: boolean; text: Catalog }) {
  const word = open ? text.quote.trading : text.quote.closed;
  return (
    <span className={open ? "mk-open" : "mk-closed"} role="img" aria-label={word} title={word} />
  );
}
