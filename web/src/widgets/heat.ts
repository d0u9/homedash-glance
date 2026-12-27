// How warm a home is, drawn on its floor plan: colour spreads from each thermometer
// through the rooms, is stopped by walls and fades with the way it has gone. The plan
// is only an image, so the walls are read from its pixels. Pure arithmetic: the floor
// plan draws the result.

// Cells of a plan, a few pixels each. A line is thin, such as furniture or a door leaf;
// a wall is thick. Both bound the home, but only walls stop the warmth in it.
export const open = 0;
export const line = 1;
export const wall = 2;
export interface Cells {
  width: number;
  height: number;
  kind: Uint8Array;
}

export interface Pixels {
  width: number;
  height: number;
  data: ArrayLike<number>; // RGBA
}

// A thermometer: where it is, as a fraction of the plan, and what it reads in °C.
export interface HeatPoint {
  x: number;
  y: number;
  value: number;
}

// HeatSettings is the deployment's: they follow how its plan is drawn, its climate and its
// taste, so there are no defaults.
export interface HeatSettings {
  reach: number; // how far colour goes, as a fraction of the plan's width
  wall_shade: number; // a cell darker than this on average is a wall; 0 is black, 255 white
  line_shade: number; // a cell with a pixel darker than this has a line in it
  colors: readonly Stop[]; // from cold to hot
}
export interface Stop {
  at: number; // °C
  color: string; // #rrggbb
}

const within = (v: unknown, from: number, to: number) =>
  typeof v === "number" && v >= from && v <= to;

// wrongSetting is the name of the first setting that is missing or wrong, null when none is.
export function wrongSetting(raw: unknown): string | null {
  const { reach, wall_shade, line_shade, colors, ...unknown } = Object(raw);
  if (!within(reach, 0.01, 2)) return "reach";
  if (!within(wall_shade, 0, 255)) return "wall_shade";
  if (!within(line_shade, 0, 255)) return "line_shade";
  const rising =
    Array.isArray(colors) &&
    colors.length > 0 &&
    colors.every(
      (c, i) =>
        Number.isFinite(c?.at) &&
        /^#[0-9a-f]{6}$/i.test(c.color) &&
        (i === 0 || c.at > colors[i - 1].at),
    );
  return rising ? (Object.keys(unknown)[0] ?? null) : "colors";
}

const cellsAcross = 256;

// cellsOf sorts an image's pixels into cells.
export function cellsOf(
  image: Pixels,
  { wall_shade, line_shade }: Pick<HeatSettings, "wall_shade" | "line_shade">,
): Cells {
  const size = Math.max(1, Math.round(image.width / cellsAcross));
  const width = Math.ceil(image.width / size);
  const height = Math.ceil(image.height / size);
  const kind = new Uint8Array(width * height);
  for (let cy = 0; cy < height; cy++)
    for (let cx = 0; cx < width; cx++) {
      let sum = 0;
      let count = 0;
      let darkest = 255;
      for (let y = cy * size; y < Math.min(image.height, (cy + 1) * size); y++)
        for (let x = cx * size; x < Math.min(image.width, (cx + 1) * size); x++) {
          const i = (y * image.width + x) * 4;
          const a = (image.data[i + 3] ?? 0) / 255;
          const shade =
            (((image.data[i] ?? 0) + (image.data[i + 1] ?? 0) + (image.data[i + 2] ?? 0)) / 3) * a +
            255 * (1 - a);
          sum += shade;
          count++;
          darkest = Math.min(darkest, shade);
        }
      kind[cy * width + cx] = sum / count < wall_shade ? wall : darkest < line_shade ? line : open;
    }
  return { width, height, kind };
}

// outsideOf marks what can be reached from the image's edge without crossing a line.
export function outsideOf({ width, height, kind }: Cells): Uint8Array {
  const outside = new Uint8Array(width * height);
  const queue: number[] = [];
  const visit = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = y * width + x;
    if (outside[i] || kind[i] !== open) return;
    outside[i] = 1;
    queue.push(i);
  };
  for (let x = 0; x < width; x++) {
    visit(x, 0);
    visit(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    visit(0, y);
    visit(width - 1, y);
  }
  for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
    const x = i % width;
    const y = (i - x) / width;
    visit(x + 1, y);
    visit(x - 1, y);
    visit(x, y + 1);
    visit(x, y - 1);
  }
  return outside;
}

// Steps to the cells around and what they cost: 5 straight, 7 across a corner and 11 for a
// knight's move, which keep a way's length within a few percent of the true one, so that
// colour spreads as a circle.
const straight = 5;
const knight = 11;
interface Step {
  dx: number;
  dy: number;
  cost: number;
}
const steps: readonly Step[] = [-2, -1, 0, 1, 2].flatMap((dy) =>
  [-2, -1, 0, 1, 2].flatMap((dx) => {
    const cost = { 1: straight, 2: 7, 5: knight }[dx ** 2 + dy ** 2];
    return cost ? [{ dx, dy, cost }] : [];
  }),
);
const besides = steps.filter((s) => s.cost < knight);

// waysFrom is the length of the shortest way from a cell to every other within reach, in
// steps' costs, around walls. Cells beyond it stay at Infinity.
function waysFrom(start: number, cells: Cells, closed: Uint8Array, reach: number): Float32Array {
  const { width, height } = cells;
  const way = new Float32Array(width * height).fill(Number.POSITIVE_INFINITY);
  const byCost: number[][] = [[start]];
  way[start] = 0;
  for (let cost = 0; cost < byCost.length && cost <= reach; cost++)
    for (const i of byCost[cost] ?? []) {
      if (way[i] !== cost) continue;
      const x = i % width;
      const y = (i - x) / width;
      for (const s of steps) {
        const nx = x + s.dx;
        const ny = y + s.dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const n = ny * width + nx;
        const next = cost + s.cost;
        // A knight's move may not jump over a wall's corner.
        const [mx, my] = [Math.trunc(s.dx / 2), Math.trunc(s.dy / 2)];
        if (s.cost === knight && (closed[i + my * width + mx] || closed[n - my * width - mx]))
          continue;
        if (closed[n] || next >= (way[n] ?? 0)) continue;
        way[n] = next;
        byCost[next] ??= [];
        byCost[next]?.push(n);
      }
    }
  return way;
}

// nearestFree is the free cell nearest to a point, since a thermometer may be drawn on a
// wall; undefined when there is none close by.
const near = 8;
function nearestFree(x: number, y: number, { width, height, kind }: Cells, closed: Uint8Array) {
  let best: number | undefined;
  let bestWay = near ** 2;
  for (let cy = Math.max(0, y - near); cy <= Math.min(height - 1, y + near); cy++)
    for (let cx = Math.max(0, x - near); cx <= Math.min(width - 1, x + near); cx++) {
      const way = (cx - x) ** 2 + (cy - y) ** 2;
      const i = cy * width + cx;
      if (kind[i] !== open || closed[i] || way >= bestWay) continue;
      best = i;
      bestWay = way;
    }
  return best;
}

export interface Heat {
  outside: Uint8Array; // 1 where the home is not
  value: Float32Array; // °C, where strength is not 0
  strength: Float32Array; // 1 at a thermometer to 0 out of reach
}

// How the warmth looks, whatever the plan: at a thermometer it is flat for about this many
// steps' cost, so that its own reading wins there without a peak, and it fades by this power.
const flat = 20;
const fading = 1.5;

// heatOf spreads the points' readings, each as far as the setting reach says. Where several
// come, the nearer counts more.
export function heatOf(cells: Cells, points: readonly HeatPoint[], far: number): Heat {
  const { width, height, kind } = cells;
  const size = width * height;
  const outside = outsideOf(cells);
  const closed = kind.map((k, i) => (k === wall || outside[i] ? 1 : 0));
  const reach = Math.max(1, Math.round(width * far)) * straight;
  const weight = new Float32Array(size);
  const sum = new Float32Array(size);
  const nearest = new Float32Array(size).fill(Number.POSITIVE_INFINITY);
  for (const p of points) {
    const x = Math.min(width - 1, Math.floor(p.x * width));
    const y = Math.min(height - 1, Math.floor(p.y * height));
    const start = nearestFree(x, y, cells, closed);
    if (start === undefined) continue;
    waysFrom(start, cells, closed, reach).forEach((way, i) => {
      if (way === Number.POSITIVE_INFINITY) return;
      const w = 1 / (way ** 2 + flat ** 2);
      weight[i] = (weight[i] ?? 0) + w;
      sum[i] = (sum[i] ?? 0) + w * p.value;
      nearest[i] = Math.min(nearest[i] ?? way, way);
    });
  }
  const value = sum.map((s, i) => (weight[i] ? s / (weight[i] ?? 1) : 0));
  const strength = nearest.map((n) => (n >= reach ? 0 : (1 - n / reach) ** fading));
  return { outside, value, strength };
}

const channels = (color: string) =>
  [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16)) as [number, number, number];

// warmthOf is a temperature's colour; between two stops it is a blend, beyond the first and
// the last it is theirs.
export function warmthOf(t: number, colors: readonly Stop[]): [number, number, number] {
  const next = colors.findIndex(({ at }) => t < at);
  const b = colors[next === -1 ? colors.length - 1 : next];
  const a = next > 0 ? colors[next - 1] : b;
  if (!a || !b) return [0, 0, 0];
  const k = a === b ? 0 : (t - a.at) / (b.at - a.at);
  const [from, to] = [channels(a.color), channels(b.color)];
  const mix = (i: 0 | 1 | 2) => Math.round(from[i] + (to[i] - from[i]) * k);
  return [mix(0), mix(1), mix(2)];
}

const strongest = 180; // the opacity at a thermometer, of 255

// paint is the heat as an RGBA image of one pixel a cell. Walls take the colour beside
// them, so that none is left pale at its edge. What borders on the outside stays clear.
export function paint(
  cells: Cells,
  points: readonly HeatPoint[],
  { reach, colors }: Pick<HeatSettings, "reach" | "colors">,
): Uint8ClampedArray<ArrayBuffer> {
  const { width, height, kind } = cells;
  const { outside, value, strength } = heatOf(cells, points, reach);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < kind.length; i++) {
    if (!strength[i] && kind[i] !== wall) continue;
    const x = i % width;
    const y = (i - x) / width;
    const around = besides
      .filter((s) => x + s.dx >= 0 && x + s.dx < width && y + s.dy >= 0 && y + s.dy < height)
      .map((s) => i + s.dy * width + s.dx);
    if (around.some((n) => outside[n])) continue;
    const from = strength[i]
      ? i
      : around.reduce((a, b) => ((strength[b] ?? 0) > (strength[a] ?? 0) ? b : a), i);
    if (!strength[from]) continue;
    out.set(warmthOf(value[from] ?? 0, colors), i * 4);
    out[i * 4 + 3] = strongest * (strength[from] ?? 0);
  }
  return out;
}
