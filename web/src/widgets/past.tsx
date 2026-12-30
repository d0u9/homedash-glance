import { useEffect, useRef, useState } from "react";
import type { ColorStop } from "../chart/colors";
import { LineChart } from "../chart/LineChart";
import { knownOf, levels, type Point } from "../chart/scale";
import { Segmented } from "../components/Segmented";
import type { DetailState } from "../data/details";
import { type Catalog, fill } from "../i18n/catalog";
import type { HomedashPast, PastSpan } from "../kinds/past";
import type { Measurement } from "../kinds/sensor";
import { scrolling } from "./motion";
import { Primary, readingFormat, SensorName, shortUnit } from "./reading";

// PastRead is where to read how a measurement was, and the clock.
export interface PastRead {
  read: (id: string) => DetailState;
  now: number;
}

// PastOf is what a list needs to show how its temperatures were: besides, the
// colours and which one is shown in full.
export interface PastOf extends PastRead {
  colors: readonly ColorStop[] | undefined;
  picked: string | undefined;
  onPick: (id: string | undefined) => void;
}

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;
// A temperature that moves by less than this looks nearly flat.
const leastSpan = 2;
// How many points the chart in full has at most. It is wide enough for a day of quarters, a
// week of hours or two months of four hours, each as it is; more are thinned out.
const everyPoint = 400;

// spansOf are the spans there are. A past in another unit than the reading now has says
// nothing about it, and is none.
function spansOf(state: DetailState, m: Measurement): readonly PastSpan[] {
  if (state.status !== "ok") return [];
  const { unit, items } = state.sample.data as HomedashPast;
  return unit === null || unit === m.unit ? items : [];
}

// spanOf is the shortest span of a measurement, the one a Spark draws.
export const spanOf = (past: PastRead, m: Measurement): PastSpan | undefined =>
  spansOf(past.read(m.id), m)[0];

const lengthOf = (s: PastSpan) => Date.parse(s.to) - Date.parse(s.from);

export interface Curve {
  x: [number, number]; // from as long ago as the span is long, to now
  mean: Point[];
  low: Point[];
  high: Point[];
}

// curveOf is a span as it is drawn: each point in the middle of its step, a gap where steps
// are missing, and the current value at the end when the newest step is not long over.
export function curveOf(span: PastSpan, now: number, current: number | null): Curve {
  const step = span.step_seconds * 1000;
  const x: [number, number] = [now - lengthOf(span), now];
  const out: Curve = { x, mean: [], low: [], high: [] };
  const add = (at: number, mean: number | null, low: number | null, high: number | null) => {
    out.mean.push([at, mean]);
    out.low.push([at, low]);
    out.high.push([at, high]);
  };
  let end: number | undefined;
  for (const p of span.points) {
    const start = Date.parse(p.at);
    const middle = start + step / 2;
    if (middle < x[0]) continue;
    if (end !== undefined && start > end) add(end, null, null, null);
    add(middle, p.mean, p.low, p.high);
    end = start + step;
  }
  // The newest step may be told only when the one after it is over, and up to an hour later.
  if (current !== null && end !== undefined && now - end < 2 * step + hourMs)
    add(now, current, current, current);
  return out;
}

// Spark is the shortest span of a measurement, small: which way it goes, not how high. One
// that moves by less than least looks nearly flat.
export function Spark({
  m,
  past,
  colors,
  least = leastSpan,
  filled,
  className = "sensor-spark",
}: {
  m: Measurement;
  past: PastRead;
  colors?: readonly ColorStop[] | undefined;
  least?: number;
  filled?: boolean;
  className?: string;
}) {
  const span = spanOf(past, m);
  const curve = span && curveOf(span, past.now, m.value);
  return (
    <LineChart
      className={className}
      lines={[{ points: curve?.mean ?? [] }]}
      spanX={curve?.x}
      leastY={least}
      colors={colors}
      filled={filled}
      dot={m.value !== null}
    />
  );
}

// ticksOf are the times under a chart: round hours of the reader's day, or its midnights,
// and now at the end. One that would touch now is left out.
export function ticksOf([from, now]: readonly [number, number], text: Catalog) {
  const length = now - from;
  const short = length <= 2 * dayMs;
  const days = short ? 0 : Math.ceil(length / dayMs / 7);
  const at = new Date(from);
  at.setHours(short ? Math.ceil((at.getHours() + 1) / 6) * 6 : 24, 0, 0, 0);
  const format = new Intl.DateTimeFormat(
    text.locale,
    short
      ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
      : days === 1
        ? { weekday: "short" }
        : { month: "numeric", day: "numeric" },
  );
  const out: { x: number; text: string }[] = [];
  while (at.getTime() < now - length * 0.1) {
    out.push({ x: at.getTime(), text: format.format(at) });
    if (short) at.setHours(at.getHours() + 6);
    else at.setDate(at.getDate() + days);
  }
  return [...out, { x: now, text: text.weather.now }];
}

// extremes label the highest and the lowest of a curve where they were.
function extremes(curve: Curve, text: Catalog, unit: string) {
  const format = readingFormat(text.locale);
  const top = knownOf(curve.high).reduce((a, b) => (b[1] > a[1] ? b : a));
  const bottom = knownOf(curve.low).reduce((a, b) => (b[1] < a[1] ? b : a));
  const say = (words: string, v: number) =>
    fill(words, { v: format.format(v) + shortUnit(unit, text) });
  return [
    { x: top[0], y: top[1], text: say(text.past.highest, top[1]) },
    // A curve of one height has its two labels at one place: both are kept apart by below.
    { x: bottom[0], y: bottom[1], text: say(text.past.lowest, bottom[1]), below: true },
  ];
}

export const spanName = (s: PastSpan, locale: string) => {
  const hours = Math.round(lengthOf(s) / hourMs);
  const [value, unit] = hours <= 48 ? [hours, "hour"] : [Math.round(hours / 24), "day"];
  return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).format(value);
};

function PastChart({ span, m, past, text }: { span: PastSpan } & Omit<PastViewProps, "room">) {
  const curve = curveOf(span, past.now, m.value);
  if (knownOf(curve.mean).length === 0) return <p className="past-none">{text.past.none}</p>;
  const all = knownOf([...curve.low, ...curve.high]).map((p) => p[1]);
  const scale = levels([Math.min(...all), Math.max(...all)], 4);
  return (
    <LineChart
      className="past-chart"
      lines={[{ points: curve.mean }]}
      band={{ low: curve.low, high: curve.high }}
      spanX={curve.x}
      leastY={leastSpan}
      levels={scale.map((y) => ({ y, text: `${y}${shortUnit(m.unit, text)}` }))}
      values={extremes(curve, text, m.unit)}
      ticks={ticksOf(curve.x, text)}
      colors={past.colors}
      dot={m.value !== null}
      most={everyPoint}
    />
  );
}

interface PastViewProps {
  room: string | null;
  m: Measurement;
  past: PastOf;
  text: Catalog;
}

// PastView is how one temperature was, in full, with a switch between the spans there are.
// On a phone the row that opens it may be a screen below: the page then moves to it.
export function PastView({ room, m, past, text }: PastViewProps) {
  const [picked, setPicked] = useState<string>();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: scrolling() });
  }, []);
  const state = past.read(m.id);
  const spans = spansOf(state, m);
  const span = spans.find((s) => s.id === picked) ?? spans[0];
  return (
    <section className="past" ref={ref}>
      <header>
        <div>
          <SensorName room={room} name={m.name} text={text} />
          <Primary m={m} text={text} />
        </div>
        {span && (
          <Segmented
            options={spans.map((s) => s.id)}
            value={span.id}
            onPick={setPicked}
            label={(id) => spanName(spans.find((s) => s.id === id) ?? span, text.locale)}
          />
        )}
        <button
          type="button"
          className="past-close"
          aria-label={text.past.close}
          title={text.past.close}
          onClick={() => past.onPick(undefined)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 7l10 10M17 7L7 17" />
          </svg>
        </button>
      </header>
      {span && <PastChart span={span} m={m} past={past} text={text} />}
      {state.status === "ok" && !span && <p className="past-none">{text.past.none}</p>}
      {state.status === "error" && <p className="past-none">{text.past.failed}</p>}
    </section>
  );
}
