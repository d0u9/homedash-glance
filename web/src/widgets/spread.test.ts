import { describe, expect, it } from "vitest";
import { type Box, spread } from "./spread";

const area = { width: 300, height: 200 };
const box = (left: number, top: number): Box => ({ left, top, width: 40, height: 24 });

function overlaps(boxes: Box[]): number {
  return boxes.flatMap((a, i) =>
    boxes
      .slice(i + 1)
      .filter(
        (b) =>
          Math.abs(a.left - b.left) < (a.width + b.width) / 2 &&
          Math.abs(a.top - b.top) < (a.height + b.height) / 2,
      ),
  ).length;
}

describe("spread", () => {
  it("leaves boxes that overlap nothing where they are", () => {
    const boxes = [box(50, 50), box(150, 50), box(10, 190)];
    expect(spread(boxes, area)).toEqual(boxes);
  });

  it("moves two boxes the shorter way, half each, keeping their order", () => {
    const [a, b] = spread([box(100, 100), box(104, 110)], area);
    expect([a?.left, b?.left]).toEqual([100, 104]);
    expect([a?.top, b?.top]).toEqual([92, 118]);
  });

  it("separates boxes on the same point, and a crowd", () => {
    expect(overlaps(spread([box(100, 100), box(100, 100)], area))).toBe(0);
    const crowd = [box(100, 100), box(102, 108), box(110, 96), box(96, 120), box(120, 112)];
    expect(overlaps(spread(crowd, area))).toBe(0);
  });

  it("keeps separated boxes inside the area", () => {
    const out = spread([box(20, 12), box(22, 14), box(21, 30)], area);
    expect(overlaps(out)).toBe(0);
    for (const b of out) {
      expect(b.left).toBeGreaterThanOrEqual(b.width / 2);
      expect(b.top).toBeGreaterThanOrEqual(b.height / 2);
    }
  });

  it("does not change its input, and ends without room", () => {
    const boxes = [box(20, 12), box(20, 12)];
    spread(boxes, { width: 40, height: 24 });
    expect(boxes).toEqual([box(20, 12), box(20, 12)]);
  });
});
