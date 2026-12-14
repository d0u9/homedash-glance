// A point is x (milliseconds) and y; a null y is a gap.
export type Point = readonly [number, number | null];

export interface Domain {
  x: readonly [number, number];
  y: readonly [number, number];
}

// domain spans every known point and any extra y values (a baseline).
export function domain(
  series: readonly (readonly Point[])[],
  extraY: readonly number[] = [],
): Domain | null {
  const known = series.flat().filter((p): p is readonly [number, number] => p[1] !== null);
  if (known.length < 2) return null;
  const xs = known.map((p) => p[0]);
  const ys = [...known.map((p) => p[1]), ...extraY];
  return { x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] };
}

// at places a value in [0, 100] across its range; a flat range sits in the middle.
export function at(v: number, [lo, hi]: readonly [number, number]): number {
  return hi === lo ? 50 : ((v - lo) / (hi - lo)) * 100;
}

// segments splits a series at gaps into runs of known points.
export function segments(points: readonly Point[]): (readonly [number, number])[][] {
  const runs: (readonly [number, number])[][] = [[]];
  for (const [x, y] of points) {
    if (y === null) runs.push([]);
    else runs[runs.length - 1]?.push([x, y]);
  }
  return runs.filter((r) => r.length > 1);
}

// thin averages a run down to at most max points, slice by slice, so a small
// chart shows the trend rather than every day's noise; the first and last
// points are kept as they are.
export function thin(
  run: readonly (readonly [number, number])[],
  max: number,
): (readonly [number, number])[] {
  if (run.length <= max) return [...run];
  const inner = run.slice(1, -1);
  const step = inner.length / (max - 2);
  const mid = Array.from({ length: max - 2 }, (_, i) => {
    const s = inner.slice(Math.floor(i * step), Math.floor((i + 1) * step));
    const mean = (k: 0 | 1) => s.reduce((n, p) => n + p[k], 0) / s.length;
    return [mean(0), mean(1)] as const;
  });
  return [
    run[0] as readonly [number, number],
    ...mid,
    run[run.length - 1] as readonly [number, number],
  ];
}

// smoothPath draws a run as an SVG path of quadratic curves through the
// midpoints between points: rounded corners that never pass outside them.
export function smoothPath(pts: readonly (readonly [number, number])[]): string {
  const f = (v: number) => v.toFixed(2);
  const [first, ...rest] = pts;
  if (!first) return "";
  let d = `M${f(first[0])},${f(first[1])}`;
  rest.forEach((p, i) => {
    const next = rest[i + 1];
    d += next
      ? ` Q${f(p[0])},${f(p[1])} ${f((p[0] + next[0]) / 2)},${f((p[1] + next[1]) / 2)}`
      : ` L${f(p[0])},${f(p[1])}`;
  });
  return d;
}
