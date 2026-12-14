import { afterEach, expect, it, vi } from "vitest";
import { canScroll, nextPage } from "./pager";

afterEach(() => vi.unstubAllGlobals());

it("wraps past either end", () => {
  expect(nextPage(0, 1, 3)).toBe(1);
  expect(nextPage(2, 1, 3)).toBe(0);
  expect(nextPage(0, -1, 3)).toBe(2);
  expect(nextPage(0, 1, 0)).toBe(0);
});

// Box is as much of an element as canScroll reads.
class Box {
  constructor(
    readonly overflowY: string,
    readonly scrollTop: number,
    readonly parentElement: Box | null = null,
    readonly clientHeight = 100,
    readonly scrollHeight = 300,
  ) {}
}

it("leaves input to a list that can still move that way", () => {
  vi.stubGlobal("Element", Box);
  vi.stubGlobal("getComputedStyle", (el: Box) => ({ overflowY: el.overflowY }));
  const can = (el: Box, dy: number) => canScroll(el as unknown as EventTarget, dy);
  const at = (scrollTop: number) => new Box("auto", scrollTop);
  expect([can(at(0), 1), can(at(0), -1)]).toEqual([true, false]);
  expect([can(at(100), 1), can(at(100), -1)]).toEqual([true, true]);
  expect([can(at(200), 1), can(at(200), -1)]).toEqual([false, true]);
  // A row inside the list counts as the list; a box that does not scroll, or fits, does not.
  expect(can(new Box("visible", 0, at(0)), 1)).toBe(true);
  expect(can(new Box("visible", 0), 1)).toBe(false);
  expect(can(new Box("auto", 0, null, 300, 300), 1)).toBe(false);
  expect(canScroll(null, 1)).toBe(false);
});
