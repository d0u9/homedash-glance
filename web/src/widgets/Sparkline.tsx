// Sparkline draws a day's prices as one SVG line with the previous close as
// a dashed baseline. Plain SVG: no chart library is needed for a line.
export function Sparkline({
  points,
  base,
  up,
}: {
  points: [number, number][];
  base?: number;
  up: boolean;
}) {
  if (points.length < 2) return <svg className="spark" aria-hidden="true" />;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  if (base !== undefined) ys.push(base);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const sx = (x: number) => ((x - x0) / (x1 - x0 || 1)) * 100;
  const sy = (y: number) => 30 - ((y - y0) / (y1 - y0 || 1)) * 28 - 1;
  const d = points.map(([x, y]) => `${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join(" ");
  return (
    <svg
      className={`spark ${up ? "up" : "down"}`}
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {base !== undefined && <line x1="0" x2="100" y1={sy(base)} y2={sy(base)} className="base" />}
      <polyline points={d} />
    </svg>
  );
}
