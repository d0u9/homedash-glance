import type { Catalog } from "../i18n/catalog";

// OpenMark is the dot before an instrument: lit while its market is open.
export function OpenMark({ open, text }: { open: boolean; text: Catalog }) {
  return (
    <span
      className={open ? "mk-state open" : "mk-state"}
      title={open ? text.quote.trading : text.quote.closed}
    />
  );
}
