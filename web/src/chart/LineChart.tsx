import {
  at,
  type Domain,
  domain,
  type Point,
  resample,
  segments,
  smoothPath,
  straightPath,
} from "./scale";

export interface Line {
  points: readonly Point[];
  className?: string;
}

export interface LineChartProps {
  lines: readonly Line[];
  bars?: { points: readonly Point[]; max: number }; // drawn from the bottom, max fills barShare
  base?: number; // a dashed reference line, such as the previous close
  values?: readonly { x: number; y: number; text: string }[]; // labels on the line
  ticks?: readonly { x: number; text: string }[]; // labels under the plot
  exact?: boolean; // every point as it is, instead of a thinned, smooth curve
  span?: readonly [number, number]; // the time the plot covers; ignored unless every point is within it
  className?: string;
}

const barShare = 35; // percent of the plot height a full bar takes
// Every line reaches the plot as at most this many points, whatever its
// range: smooth curves without each day's spikes, the same for every range.
const linePoints = 24;

// LineChart draws lines, optional bars and a baseline in SVG, and places
// text in HTML over it so labels keep their size when the plot stretches.
// Plain SVG: no chart library is needed for lines and bars.
export function LineChart({
  lines,
  bars,
  base,
  values = [],
  ticks = [],
  exact = false,
  span,
  className,
}: LineChartProps) {
  const known = domain(
    lines.map((l) => l.points),
    base === undefined ? [] : [base],
  );
  if (!known) return <div className={`chart ${className ?? ""}`} aria-hidden="true" />;
  // A span that leaves points out, such as the next session's before it opens,
  // would draw them outside the plot.
  const covers = span && span[0] <= known.x[0] && known.x[1] <= span[1];
  const d: Domain = covers ? { ...known, x: span } : known;
  const path = (run: readonly (readonly [number, number])[]) => {
    const place = ([px, py]: readonly [number, number]) => [x(px), y(py)] as const;
    return exact ? straightPath(run.map(place)) : smoothPath(resample(run, linePoints).map(place));
  };
  // Leave room above the line for value labels and below it for bars.
  const top = values.length ? 22 : 4;
  const bottom = bars ? barShare : 4;
  const y = (v: number) => top + (100 - top - bottom) * (1 - at(v, d.y) / 100);
  const x = (v: number) => at(v, d.x);
  return (
    <div className={`chart ${className ?? ""}`} aria-hidden="true">
      <div className="chart-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {bars && <Bars bars={bars} d={d} />}
          {base !== undefined && (
            <line className="chart-base" x1="0" x2="100" y1={y(base)} y2={y(base)} />
          )}
          {lines.map((l, i) =>
            segments(l.points).map((run) => (
              <path key={`${i}-${run[0]?.[0]}`} className={l.className} d={path(run)} />
            )),
          )}
        </svg>
        {values.map((v) => (
          <span key={v.x} className="chart-value" style={{ left: `${x(v.x)}%`, top: `${y(v.y)}%` }}>
            {v.text}
          </span>
        ))}
      </div>
      {ticks.length > 0 && (
        <div className="chart-ticks">
          {ticks.map((t) => (
            <span key={t.x} style={{ left: `${x(t.x)}%` }}>
              {t.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Bars({ bars, d }: { bars: NonNullable<LineChartProps["bars"]>; d: Domain }) {
  const n = bars.points.length;
  const w = n > 1 ? 50 / n : 2; // half a slot, in percent
  return (
    <>
      {bars.points.map(([bx, by]) =>
        by === null || by <= 0 ? null : (
          <rect
            key={bx}
            className="chart-bar"
            x={at(bx, d.x) - w / 2}
            width={w}
            y={100 - (by / bars.max) * barShare}
            height={(by / bars.max) * barShare}
          />
        ),
      )}
    </>
  );
}
