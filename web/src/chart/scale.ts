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
