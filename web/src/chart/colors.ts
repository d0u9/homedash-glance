// ColorStop says which colour a value has; between two they blend. A scale is one stop or
// more, rising. It is a deployment's setting: no scale is in code.
export interface ColorStop {
  at: number;
  color: string; // #rrggbb
}

// isScale tells whether raw is a scale of colours: one or more stops, rising.
export const isScale = (raw: unknown): raw is readonly ColorStop[] =>
  Array.isArray(raw) &&
  raw.length > 0 &&
  raw.every(
    (c, i) =>
      Number.isFinite(c?.at) &&
      /^#[0-9a-f]{6}$/i.test(c.color) &&
      (i === 0 || c.at > raw[i - 1].at),
  );

const channels = (color: string) =>
  [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16)) as [number, number, number];

// warmthOf is a temperature's colour; between two stops it is a blend, beyond the first and
// the last it is theirs.
export function warmthOf(t: number, colors: readonly ColorStop[]): [number, number, number] {
  const next = colors.findIndex(({ at }) => t < at);
  const b = colors[next === -1 ? colors.length - 1 : next];
  const a = next > 0 ? colors[next - 1] : b;
  if (!a || !b) return [0, 0, 0];
  const k = a === b ? 0 : (t - a.at) / (b.at - a.at);
  const [from, to] = [channels(a.color), channels(b.color)];
  const mix = (i: 0 | 1 | 2) => Math.round(from[i] + (to[i] - from[i]) * k);
  return [mix(0), mix(1), mix(2)];
}

// colorAt is that colour as a style has it.
export const colorAt = (t: number, colors: readonly ColorStop[]) =>
  `rgb(${warmthOf(t, colors).join(", ")})`;
