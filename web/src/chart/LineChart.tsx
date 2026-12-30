import { type CSSProperties, useId } from "react";
import { type ColorStop, colorAt } from "./colors";
import {
  at,
  atLeast,
  type Domain,
  domain,
  knownOf,
  type Point,
  resample,
  segments,
  smoothPath,
} from "./scale";

export interface Line {
  points: readonly Point[];
}

export interface LineChartProps {
  lines: readonly Line[];
  bars?: { points: readonly Point[]; max: number }; // drawn from the bottom, max fills barShare
  band?: { low: readonly Point[]; high: readonly Point[] }; // how far it went, behind the lines
  spanX?: readonly [number, number]; // the x range to show; the points' own without it
  leastY?: number; // the shortest y range to show
  base?: number; // a reference line, such as the previous close
  levels?: readonly { y: number; text: string }[]; // a scale: lines across, labels at their left
  values?: readonly { x: number; y: number; text: string; below?: boolean }[]; // labels on the line
  ticks?: readonly { x: number; text: string }[]; // labels under the plot
  colors?: readonly ColorStop[]; // the lines' colour by value, rising
  dot?: boolean; // marks where the first line ends
  filled?: boolean; // tints what is under the first line, less and less further down
  most?: number; // how many points a line may have
  className?: string;
}

type Place = (v: number) => number;
type Run = readonly (readonly [number, number])[];

const barShare = 35; // percent of the plot height a full bar takes
// Every line reaches the plot as at most this many points, whatever its
// range: smooth curves without each day's spikes, the same for every range.
const linePoints = 24;

// LineChart draws lines, optional bars and a baseline in SVG, and places
// text in HTML over it so labels keep their size when the plot stretches.
// Plain SVG: no chart library is needed for lines and bars.
export function LineChart(props: LineChartProps) {
  const { lines, bars, band, spanX, leastY = 0, base, levels = [], className } = props;
  const { values = [], ticks = [], colors, dot, filled, most = linePoints } = props;
  const id = `scale${useId().replace(/\W/g, "")}`;
  const known: Domain | null = domain(
    [...lines.map((l) => l.points), ...(band ? [band.low, band.high] : [])],
    base === undefined ? [] : [base],
    spanX,
  );
  if (!known) return <div className={`chart ${className ?? ""}`} aria-hidden="true" />;
  const d = { x: known.x, y: atLeast(known.y, leastY) };
  // Leave room above the line for value labels and below it for bars.
  const top = values.length ? 22 : 4;
  const bottom = bars ? barShare : values.some((v) => v.below) ? 14 : 4;
  const y = (v: number) => top + (100 - top - bottom) * (1 - at(v, d.y) / 100);
  const x = (v: number) => at(v, d.x);
  const path = (run: Run) =>
    smoothPath(resample(run, most).map(([px, py]) => [x(px), y(py)] as const));
  const paint = colors && `url(#${id})`;
  return (
    <div className={`chart ${className ?? ""}`} aria-hidden="true">
      <div className="chart-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {colors && <Scale id={id} colors={colors} y={y} />}
          {levels.map((l) => (
            <line key={l.y} className="chart-level" x1="0" x2="100" y1={y(l.y)} y2={y(l.y)} />
          ))}
          {bars && <Bars bars={bars} d={d} />}
          {base !== undefined && (
            <line className="chart-base" x1="0" x2="100" y1={y(base)} y2={y(base)} />
          )}
          {band && <Band band={band} path={path} paint={paint} />}
          {filled && <Under id={`${id}-under`} points={lines[0]?.points ?? []} path={path} x={x} />}
          {lines.map((l, i) =>
            segments(l.points).map((run) => (
              <path key={`${i}-${run[0]?.[0]}`} style={{ stroke: paint }} d={path(run)} />
            )),
          )}
        </svg>
        <Labels levels={levels} values={values} x={x} y={y} />
        {dot && <Dot points={lines[0]?.points ?? []} x={x} y={y} colors={colors} />}
      </div>
      {ticks.length > 0 && (
        <div className="chart-ticks">
          {ticks.map((t) => (
            <span key={t.x} style={across(x(t.x))}>
              {t.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// across puts a label at x percent. --x lets a style keep it inside the plot at the ends.
const across = (x: number, more?: CSSProperties) =>
  ({ left: `${x}%`, "--x": `${-x}%`, ...more }) as CSSProperties;

function Labels({
  levels,
  values,
  x,
  y,
}: {
  levels: NonNullable<LineChartProps["levels"]>;
  values: NonNullable<LineChartProps["values"]>;
  x: Place;
  y: Place;
}) {
  return (
    <>
      {levels.map((l) => (
        <span key={l.y} className="chart-level-text" style={{ top: `${y(l.y)}%` }}>
          {l.text}
        </span>
      ))}
      {values.map((v) => (
        <span
          key={`${v.x} ${v.text}`}
          className={v.below ? "chart-value below" : "chart-value"}
          style={across(x(v.x), { top: `${y(v.y)}%` })}
        >
          {v.text}
        </span>
      ))}
    </>
  );
}

// Dot marks the last known point, in its colour.
function Dot({
  points,
  x,
  y,
  colors,
}: {
  points: readonly Point[];
  x: Place;
  y: Place;
  colors: readonly ColorStop[] | undefined;
}) {
  const last = knownOf(points).at(-1);
  if (!last) return null;
  const color = colors && colorAt(last[1], colors);
  const place = { left: `${x(last[0])}%`, top: `${y(last[1])}%` };
  return <i className="chart-dot" style={{ ...place, color }} />;
}

// Band fills between two lines, which have the same gaps.
function Band({
  band,
  path,
  paint,
}: {
  band: NonNullable<LineChartProps["band"]>;
  path: (run: Run) => string;
  paint: string | undefined;
}) {
  const lows = segments(band.low);
  return (
    <>
      {segments(band.high).map((high, i) => (
        <path
          key={high[0]?.[0]}
          className="chart-band"
          style={{ fill: paint }}
          d={`${path(high)} L${path([...(lows[i] ?? [])].reverse()).slice(1)} Z`}
        />
      ))}
    </>
  );
}

// Under fills from a line to the bottom of the plot, a gap left out. It has the chart's one
// colour and fades away, so that the line stays what is seen.
function Under({
  id,
  points,
  path,
  x,
}: {
  id: string;
  points: readonly Point[];
  path: (run: Run) => string;
  x: Place;
}) {
  return (
    <>
      <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="currentColor" stopOpacity="0.28" />
        <stop offset="1" stopColor="currentColor" stopOpacity="0" />
      </linearGradient>
      {segments(points).map((run) => {
        const from = run[0]?.[0] ?? 0;
        const to = run.at(-1)?.[0] ?? from;
        return (
          <path
            key={from}
            className="chart-under"
            style={{ fill: `url(#${id})` }}
            d={`${path(run)} L${x(to)} 100 L${x(from)} 100 Z`}
          />
        );
      })}
    </>
  );
}

// Scale is the colours as a gradient that stands where their values are on the plot, so that
// a value has the same colour in every chart.
function Scale({ id, colors, y }: { id: string; colors: readonly ColorStop[]; y: Place }) {
  const range = [colors[0]?.at ?? 0, colors.at(-1)?.at ?? 1] as const;
  return (
    <linearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1="0"
      x2="0"
      y1={y(range[0])}
      y2={y(range[1])}
    >
      {colors.map((c) => (
        <stop key={c.at} offset={at(c.at, range) / 100} style={{ stopColor: c.color }} />
      ))}
    </linearGradient>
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
