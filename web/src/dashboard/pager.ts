import { useEffect, useState } from "react";

// nextPage moves by delta pages, wrapping past either end.
export function nextPage(index: number, delta: number, count: number): number {
  return count === 0 ? 0 : (((index + delta) % count) + count) % count;
}

const wheelQuietMs = 150; // a wheel gesture ends after this long without events
const swipePx = 40;

// usePager turns wheel, swipe and keys into whole-page steps and returns
// to the first page after idleSeconds without input (0: never).
export function usePager(count: number, idleSeconds: number): number {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    let gestureOpen = true;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let idle: ReturnType<typeof setTimeout> | undefined;
    let touchY: number | null = null;
    const step = (delta: number) => setIndex((i) => nextPage(i, delta, count));
    const touched = () => {
      clearTimeout(idle);
      if (idleSeconds > 0) idle = setTimeout(() => setIndex(0), idleSeconds * 1000);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      touched();
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        gestureOpen = true;
      }, wheelQuietMs);
      if (!gestureOpen || Math.abs(e.deltaY) < 4) return;
      gestureOpen = false;
      step(Math.sign(e.deltaY));
    };
    const onTouchStart = (e: TouchEvent) => {
      touched();
      touchY = e.touches[0]?.clientY ?? null;
    };
    const onTouchEnd = (e: TouchEvent) => {
      const y = e.changedTouches[0]?.clientY;
      if (touchY !== null && y !== undefined && Math.abs(touchY - y) >= swipePx)
        step(Math.sign(touchY - y));
      touchY = null;
    };
    const keys: Record<string, number> = {
      ArrowDown: 1,
      PageDown: 1,
      " ": 1,
      ArrowUp: -1,
      PageUp: -1,
    };
    const onKey = (e: KeyboardEvent) => {
      touched();
      const delta = keys[e.key];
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
  return Math.min(index, Math.max(count - 1, 0));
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
