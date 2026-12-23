import type { Catalog } from "../i18n/catalog";

interface Props {
  onSwap: () => void;
  text: Catalog;
  className?: string;
}

// SwapButton turns a currency pair round; nothing else has one.
export function SwapButton({ onSwap, text, className = "swap" }: Props) {
  return (
    <button
      type="button"
      className={className}
      aria-label={text.quote.flip}
      title={text.quote.flip}
      onClick={onSwap}
    >
      {text.quote.flipMark}
    </button>
  );
}
