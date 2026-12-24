import type { Catalog } from "../i18n/catalog";

// NoPriceMark stands before an instrument whose price is unknown, in place
// of its OpenMark or SwapButton.
export function NoPriceMark({ text }: { text: Catalog }) {
  return (
    <span
      className="mk-noprice"
      role="img"
      aria-label={text.quote.noPrice}
      title={text.quote.noPrice}
    >
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" />
        <path d="M6 3.2v3.4M6 8.4v.6" fill="none" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    </span>
  );
}
