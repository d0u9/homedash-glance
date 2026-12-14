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

// Reference page sizes in CSS pixels; the page scales to fill the screen.
const landscape = { w: 1280, h: 720 };

function readFit() {
  const portrait = window.innerHeight > window.innerWidth;
  const w = portrait ? landscape.h : landscape.w;
  const h = portrait ? landscape.w : landscape.h;
  return { portrait, scale: Math.min(window.innerWidth / w, window.innerHeight / h) };
}

// usePageFit is the page's orientation and its scale to fill the window.
export function usePageFit(): { portrait: boolean; scale: number } {
  const [fit, setFit] = useState({ portrait: false, scale: 1 });
  useEffect(() => {
    const onResize = () => setFit(readFit());
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return fit;
}
