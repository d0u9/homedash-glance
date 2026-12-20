import { useEffect, useState } from "react";

// nextPage moves by delta pages, wrapping past either end.
export function nextPage(index: number, delta: number, count: number): number {
  return count === 0 ? 0 : (((index + delta) % count) + count) % count;
}

// canScroll reports whether target or one of its ancestors is a scrolling
// list that can still move by dy (down when positive). Such input scrolls
// that list and does not turn the page.
export function canScroll(target: EventTarget | null, dy: number): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight) {
      if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0)
        return true;
    }
  }
  return false;
}

const wheelQuietMs = 150; // a wheel gesture ends after this long without events
const pageKeys: Readonly<Record<string, number>> = {
  ArrowDown: 1,
  PageDown: 1,
  " ": 1,
  ArrowUp: -1,
  PageUp: -1,
};
const swipePx = 40;

// usePager turns wheel, swipe and keys into whole-page steps and returns
// to the first page after idleSeconds without input (0: never). It returns
// the page and a count of idle returns, which lists use to go back to their start.
// A list under the pointer scrolls natively; the wheel gesture that reaches
// its end does not also turn the page.
// place holds the page between visits, for a dashboard left and come back to.
export function usePager(
  count: number,
  idleSeconds: number,
  place: { current: number },
): [number, number] {
  const [index, setIndex] = useState(place.current);
  useEffect(() => {
    place.current = index;
  }, [place, index]);
  const [rests, setRests] = useState(0);
  useEffect(() => {
    let gestureOpen = true;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let idle: ReturnType<typeof setTimeout> | undefined;
    let touchY: number | null = null;
    let touchInList = false;
    const step = (delta: number) => setIndex((i) => nextPage(i, delta, count));
    const touched = () => {
      clearTimeout(idle);
      if (idleSeconds > 0)
        idle = setTimeout(() => {
          setIndex(0);
          setRests((n) => n + 1);
        }, idleSeconds * 1000);
    };
    const onWheel = (e: WheelEvent) => {
      touched();
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        gestureOpen = true;
      }, wheelQuietMs);
      if (canScroll(e.target, e.deltaY)) {
        gestureOpen = false;
        return;
      }
      e.preventDefault();
      if (!gestureOpen || Math.abs(e.deltaY) < 4) return;
      gestureOpen = false;
      step(Math.sign(e.deltaY));
    };
    const onTouchStart = (e: TouchEvent) => {
      touched();
      touchY = e.touches[0]?.clientY ?? null;
      touchInList = canScroll(e.target, 1) || canScroll(e.target, -1);
    };
    const onTouchEnd = (e: TouchEvent) => {
      const y = e.changedTouches[0]?.clientY;
      if (!touchInList && touchY !== null && y !== undefined && Math.abs(touchY - y) >= swipePx)
        step(Math.sign(touchY - y));
      touchY = null;
    };
    const onKey = (e: KeyboardEvent) => {
      touched();
      const delta = pageKeys[e.key];
      if (delta !== undefined) {
        e.preventDefault();
        step(delta);
      }
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointermove", touched);
    touched();
    return () => {
      clearTimeout(quiet);
      clearTimeout(idle);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointermove", touched);
    };
  }, [count, idleSeconds]);
  return [Math.min(index, Math.max(count - 1, 0)), rests];
}

// The page is laid out at a reference size and scaled to fill the window,
// as StandBy does. The reference is a MacBook Pro browser window, where a
// cell is about as large as an Apple small widget on the Mac.
export const reference = { w: 1520, h: 776 };

const readScale = () => Math.min(window.innerWidth / reference.w, window.innerHeight / reference.h);

// usePageFit is the page's scale to fill the window.
export function usePageFit(): number {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const onResize = () => setScale(readScale());
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return scale;
}
