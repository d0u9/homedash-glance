import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";

// Reading is where a phone's reader is: the first card still on the screen,
// and how far its top is above the screen's. Unlike a scroll offset it holds
// when the phone is turned, since a card keeps its height.
export interface Reading {
  card: number;
  offset: number;
}

// readingAt finds the reading from the cards' edges, relative to the top of
// the scrolled area; null when no card is on or below the screen.
export function readingAt(cards: readonly { top: number; bottom: number }[]): Reading | null {
  const card = cards.findIndex((c) => c.bottom > 0);
  const top = cards[card]?.top;
  return top === undefined ? null : { card, offset: -top };
}

// edges are the cards' edges relative to the top of the scrolled area.
function edges(el: HTMLElement) {
  const { top } = el.getBoundingClientRect();
  return Array.from(el.querySelectorAll(".page-grid > *"), (card) => {
    const r = card.getBoundingClientRect();
    return { top: r.top - top, bottom: r.bottom - top };
  });
}

// useReading keeps place at what the reader scrolled to, and returns there
// when the dashboard opens again or its width changes. It gives the scroll
// handler for el.
export function useReading(
  el: RefObject<HTMLElement | null>,
  place: { current: Reading | null },
): () => void {
  const width = useRef(0);
  const restored = useRef<number | null>(null); // the offset set here, not by the reader
  const restore = useCallback(() => {
    const area = el.current;
    if (!area || area.clientWidth === width.current) return false;
    width.current = area.clientWidth;
    const at = place.current;
    const card = at && edges(area)[at.card];
    if (card) {
      area.scrollTop += card.top + at.offset;
      restored.current = area.scrollTop;
    }
    return true;
  }, [el, place]);
  useLayoutEffect(() => {
    restore();
    window.addEventListener("resize", restore);
    return () => window.removeEventListener("resize", restore);
  }, [restore]);
  return () => {
    // A new width moves the offset by itself; that is not the reader scrolling.
    if (!el.current || restore() || el.current.scrollTop === restored.current) return;
    restored.current = null;
    place.current = readingAt(edges(el.current));
  };
}
