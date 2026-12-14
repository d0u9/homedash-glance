import common from "../../../contracts/common/schema.json";

// The size table lives in the common schema (contracts.WidgetSizes reads
// the same one). A page is two 2×2 halves: side by side in landscape,
// stacked in portrait.
const table = common.$defs.WidgetSize;

export type WidgetSize = keyof (typeof table)["x-shapes"];
const shapes: Record<WidgetSize, { w: number; h: number }> = table["x-shapes"];
export const widgetSizes = Object.keys(shapes) as WidgetSize[];

export function isWidgetSize(s: unknown): s is WidgetSize {
  return typeof s === "string" && Object.hasOwn(shapes, s);
}

// Slot is where a widget sits: its half, and its row, column and span
// inside that half. A whole-page widget has half "page".
export interface Slot {
  half: 0 | 1 | "page";
  row: number;
  col: number;
  w: number;
  h: number;
}

// placePage puts widgets in order, first fit, into the two halves. It
// returns null for a widget that does not fit; that happens only when the
// page's cells exceed its capacity (testdata/page-fit/vectors.json).
export function placePage(sizes: readonly WidgetSize[]): (Slot | null)[] {
  const used: [Set<string>, Set<string>] = [new Set(), new Set()];
  const free = (half: 0 | 1, row: number, col: number, w: number, h: number) => {
    for (let r = row; r < row + h; r++)
      for (let c = col; c < col + w; c++)
        if (r > 1 || c > 1 || used[half].has(`${r},${c}`)) return false;
    return true;
  };
  return sizes.map((size) => {
    const { w, h } = shapes[size];
    if (w > 2) {
      // Wider than a half: the whole page.
      if (used[0].size || used[1].size) return null;
      for (const half of used) for (let i = 0; i < 4; i++) half.add(`${i >> 1},${i & 1}`);
      return { half: "page", row: 0, col: 0, w, h };
    }
    for (const half of [0, 1] as const)
      for (let i = 0; i < 4; i++) {
        const row = i >> 1;
        const col = i & 1;
        if (!free(half, row, col, w, h)) continue;
        for (let r = row; r < row + h; r++)
          for (let c = col; c < col + w; c++) used[half].add(`${r},${c}`);
        return { half, row, col, w, h };
      }
    return null;
  });
}

// gridArea is a slot's CSS grid area in each orientation. In portrait a
// whole-page widget shows as large in the first half, as on iPhone.
export function gridArea(slot: Slot, portrait: boolean): string {
  if (slot.half === "page") return portrait ? "1 / 1 / span 2 / span 2" : "1 / 1 / span 2 / span 4";
  const row = 1 + slot.row + (portrait ? slot.half * 2 : 0);
  const col = 1 + slot.col + (portrait ? 0 : slot.half * 2);
  return `${row} / ${col} / span ${slot.h} / span ${slot.w}`;
}
