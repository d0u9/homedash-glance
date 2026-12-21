import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";

// Reading is where a reader is: the first card still on the screen, by its
// key, and how far its top is above the screen's. Unlike a scroll offset it
// holds when the screen is turned or the cards are reordered, since a card
// keeps its key and its height.
export interface Reading {
  card: string;
  offset: number;
}

// Edge is a card's key and its edges, relative to the top of the scrolled area.
export interface Edge {
  key: string;
  top: number;
  bottom: number;
}

// readingAt finds the reading from the cards' edges; null when no card is on
// or below the screen.
export function readingAt(cards: readonly Edge[]): Reading | null {
  const card = cards.find((c) => c.bottom > 0);
  return card ? { card: card.key, offset: -card.top } : null;
}

// scrollBy is how far to scroll so that the card read is where it was; null
// when that card is gone.
export function scrollBy(cards: readonly Edge[], at: Reading): number | null {
  const card = cards.find((c) => c.key === at.card);
  return card ? card.top + at.offset : null;
}

// edges are the edges of the cards that match selector. A card's key is its
// data-card attribute, or its place in the list when it has none.
function edges(el: HTMLElement, selector: string): Edge[] {
  const { top } = el.getBoundingClientRect();
  return Array.from(el.querySelectorAll(selector), (card, i) => {
    const r = card.getBoundingClientRect();
    return {
      key: card.getAttribute("data-card") ?? String(i),
      top: r.top - top,
      bottom: r.bottom - top,
    };
  });
}

// useReading keeps place at what the reader scrolled to among the cards that match selector, and
// returns there when the page opens again or its width changes. It gives the
// scroll handler for el.
export function useReading(
  el: RefObject<HTMLElement | null>,
  place: { current: Reading | null },
  selector: string,
): () => void {
  const width = useRef(0);
  const restored = useRef<number | null>(null); // the offset set here, not by the reader
  const restore = useCallback(() => {
    const area = el.current;
    if (!area || area.clientWidth === width.current) return false;
    width.current = area.clientWidth;
    const by = place.current && scrollBy(edges(area, selector), place.current);
    if (by !== null) {
      area.scrollTop += by;
      restored.current = area.scrollTop;
    }
    return true;
  }, [el, place, selector]);
  useLayoutEffect(() => {
    restore();
    window.addEventListener("resize", restore);
    return () => window.removeEventListener("resize", restore);
  }, [restore]);
  return () => {
    // A new width moves the offset by itself; that is not the reader scrolling.
    if (!el.current || restore() || el.current.scrollTop === restored.current) return;
    restored.current = null;
    place.current = readingAt(edges(el.current, selector));
  };
}
