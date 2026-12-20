import common from "../../../contracts/common/schema.json";

// The size table lives in the common schema (contracts.WidgetSizes reads
// the same one): each size's shape in cells and the page's shape.
const table = common.$defs.WidgetSize;

export type WidgetSize = keyof (typeof table)["x-shapes"];
type Shape = { w: number; h: number };
const shapes: Record<WidgetSize, Shape> = table["x-shapes"];
export const page: Shape = table["x-page"];
export const widgetSizes = Object.keys(shapes) as WidgetSize[];

export function isWidgetSize(s: unknown): s is WidgetSize {
  return typeof s === "string" && Object.hasOwn(shapes, s);
}

export const cells = (size: WidgetSize) => shapes[size].w * shapes[size].h;

// Block is a rectangle of cells on the page.
export interface Block {
  row: number;
  col: number;
  w: number;
  h: number;
}

// blocks lists the blocks of one shape inside at, in fill order. A block
// splits in two along its longer side (its height when square), first
// half first, down to single cells. Every size is one of these blocks, so
// the page is a tree and each widget takes one node.
export function blocks(at: Block, w: number, h: number): Block[] {
  if (at.w === w && at.h === h) return [at];
  if (at.w * at.h <= w * h) return [];
  const wide = at.w > at.h;
  const first = wide ? { ...at, w: at.w / 2 } : { ...at, h: at.h / 2 };
  const second = wide ? { ...first, col: at.col + first.w } : { ...first, row: at.row + first.h };
  return [...blocks(first, w, h), ...blocks(second, w, h)];
}

export const cellsOf = (b: Block) =>
  Array.from(
    { length: b.w * b.h },
    (_, i) => `${b.row + Math.floor(i / b.w)},${b.col + (i % b.w)}`,
  );

export const wholePage: Block = { row: 0, col: 0, ...page };

// firstFree is the first block of a size whose cells are all unused.
export function firstFree(size: WidgetSize, used: ReadonlySet<string>): Block | undefined {
  const { w, h } = shapes[size];
  return blocks(wholePage, w, h).find((b) => cellsOf(b).every((c) => !used.has(c)));
}

// placePage puts each widget, in order, in the first free block of its
// size. It returns null for a widget that does not fit; that happens only
// when the widgets' cells exceed the page (testdata/page-fit/vectors.json).
export function placePage(sizes: readonly WidgetSize[]): (Block | null)[] {
  const used = new Set<string>();
  return sizes.map((size) => {
    const free = firstFree(size, used);
    if (!free) return null;
    for (const c of cellsOf(free)) used.add(c);
    return free;
  });
}

// phoneArea is a widget's CSS grid area on a phone, whose page is as wide as
// a large widget: the same cells, with the part that is too wide moved below.
export function phoneArea(size: WidgetSize): string {
  const w = Math.min(shapes[size].w, shapes.large.w);
  return `span ${cells(size) / w} / span ${w}`;
}

// phoneOrder is a page's widgets in the order a phone shows them: by
// phone_order, then those without one; ties keep the file's order.
export function phoneOrder<T extends { phone_order?: number }>(widgets: readonly T[]): T[] {
  const place = (w: T) => w.phone_order ?? Number.MAX_SAFE_INTEGER;
  return [...widgets].sort((a, b) => place(a) - place(b));
}

// gridArea is a block's CSS grid area.
export function gridArea(b: Block): string {
  return `${b.row + 1} / ${b.col + 1} / span ${b.h} / span ${b.w}`;
}
