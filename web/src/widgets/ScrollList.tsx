import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { Catalog } from "../i18n/catalog";
import { scrolling } from "./motion";

// ListReset counts the dashboard's idle returns; every list goes back to its
// start when it changes, and what was opened from one is closed.
export const ListReset = createContext(0);

type At = "fits" | "start" | "middle" | "end";

// where tells where a list is scrolled to, with a small tolerance. foot is the height its
// button takes from it now, which the list has back when it fits.
export function where(el: HTMLElement, foot = 0): At {
  if (el.scrollHeight <= el.clientHeight + foot + 2) return "fits";
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) return "end";
  return el.scrollTop > 0 ? "middle" : "start";
}

// ScrollList is a list that may not fit its card. It scrolls by wheel and
// touch, fades its last row while more rows are below, and offers one
// button under the rows, never over them: more while rows are below, back to
// the start at the end. On a phone its card grows instead (phone.css), so it
// always fits.
export function ScrollList({
  text,
  className,
  children,
}: {
  text: Catalog;
  className: string;
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<At>("fits");
  const reset = useContext(ListReset);
  const measure = () => {
    if (list.current) setAt(where(list.current, foot.current?.offsetHeight));
  };
  useEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (list.current) ro.observe(list.current);
    return () => ro.disconnect();
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset is the trigger
  useEffect(() => {
    list.current?.scrollTo({ top: 0 });
  }, [reset]);
  const step = () => {
    const el = list.current;
    if (!el) return;
    if (at === "end") el.scrollTo({ top: 0, behavior: scrolling() });
    else el.scrollBy({ top: el.clientHeight * 0.8, behavior: scrolling() });
  };
  const below = at === "start" || at === "middle";
  const scrolls = at !== "fits";
  return (
    <div className="scroll-list">
      <div
        ref={list}
        className={`${className} scroll-body${below ? " below" : ""}`}
        onScroll={measure}
      >
        {children}
      </div>
      {scrolls && (
        <div ref={foot} className="scroll-foot">
          <button type="button" className="scroll-button" onClick={step}>
            {at === "end" ? text.list.start : text.list.more}
          </button>
        </div>
      )}
    </div>
  );
}
