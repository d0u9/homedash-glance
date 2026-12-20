import { useMemo, useState } from "react";
import type { Catalog } from "../i18n/catalog";
import type { Instrument } from "../kinds/quote";
import { invert, pairLabel } from "../market/quote";

// Swaps are the currency pairs shown the other way round, shared by the
// markets page and the instruments' pages.
export interface Swaps {
  has: (id: string) => boolean;
  toggle: (id: string) => void;
}

export function useSwaps(): Swaps {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  return useMemo(
    () => ({
      has: (id) => ids.has(id),
      toggle: (id) =>
        setIds((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id]))),
    }),
    [ids],
  );
}

// useShown is the instrument as the page shows it. A swapped pair is named
// by its currencies, since its own name says them in the other order.
export function useShown(ins: Instrument, swapped: boolean): Instrument {
  return useMemo(() => {
    const shown = swapped ? invert(ins) : ins;
    return swapped && shown.pair ? { ...shown, name: pairLabel(shown.pair) } : shown;
  }, [ins, swapped]);
}

// code is what stands beside the name: a pair's currencies, or the ticker;
// empty when the name already says it.
export function code(ins: Instrument): string {
  const c = ins.pair ? pairLabel(ins.pair) : ins.symbol;
  return c === ins.name ? "" : c;
}

// SwapButton turns a currency pair round; nothing else has one.
export function SwapButton({ ins, swaps, text }: { ins: Instrument; swaps: Swaps; text: Catalog }) {
  if (!ins.pair) return null;
  return (
    <button
      type="button"
      className="swap"
      aria-label={text.quote.flip}
      title={text.quote.flip}
      onClick={() => swaps.toggle(ins.id)}
    >
      {text.quote.flipMark}
    </button>
  );
}
