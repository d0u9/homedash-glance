import { useState } from "react";
import { LineChart } from "../chart/LineChart";
import type { Point } from "../chart/scale";
import type { DetailState } from "../data/details";
import { type Catalog, fill } from "../i18n/catalog";
import type { HomedashBars } from "../kinds/bars";
import type { Instrument } from "../kinds/quote";
import { formatChange, formatPrice } from "../market/format";
import { changePct, delta, inverse, invert, pairLabel, pct, trading } from "../market/quote";
import { type Range, rangeCloses, ranges } from "../market/range";
import { InputStatus, Updated } from "./InputStatus";
import { ScrollList } from "./ScrollList";
import { defineWidget, kindData, type Parsed, type WidgetProps } from "./types";

interface Options {
  history?: string; // the detail that serves daily bars; no range switch without it
  pairs: boolean; // rows are currency pairs and can be flipped
}

function parseOptions(raw: Readonly<Record<string, unknown>>, text: Catalog): Parsed<Options> {
  const { history, pairs = false } = raw;
  if (history !== undefined && typeof history !== "string")
    return { ok: false, error: fill(text.option.string, { name: "history" }) };
  if (typeof pairs !== "boolean")
    return { ok: false, error: fill(text.option.boolean, { name: "pairs" }) };
  return { ok: true, value: { history, pairs } };
}

interface Series {
  points: Point[];
  base: number | null;
  pct: number | null;
  change: number | null; // price less base, in the instrument's currency
  loading: boolean;
}

// series is what a row draws and compares for a range: today's session
// against the previous close, or the range's closes against its first.
// ins is already flipped when flip is set; the bars are not.
export function series(
  ins: Instrument,
  range: Range,
  state: DetailState | null,
  flip: boolean,
): Series {
  // The week is in the quote itself, intraday; the longer ranges come from the bars.
  if (range === "1W") {
    const points = ins.week.points.map(([t, v]): Point => [Date.parse(t), v]);
    const first = points.find(([, v]) => v !== null)?.[1] ?? null;
    return {
      points,
      base: first,
      pct: pct(ins.price, first),
      change: delta(ins.price, first),
      loading: false,
    };
  }
  if (range === "1D" || !state) {
    const points = ins.spark.points.map(([t, v]): Point => [Date.parse(t), v]);
    return {
      points,
      base: ins.previous_close,
      pct: changePct(ins),
      change: delta(ins.price, ins.previous_close),
      loading: false,
    };
  }
  if (state.status !== "ok")
    return { points: [], base: null, pct: null, change: null, loading: true };
  const closes = rangeCloses(state.sample.data as HomedashBars, range);
  const points = closes.map(([t, v]): Point => [t, flip ? inverse(v) : v]);
  const first = points[0]?.[1] ?? null;
  return {
    points,
    base: first,
    pct: pct(ins.price, first),
    change: delta(ins.price, first),
    loading: false,
  };
}

interface RowProps {
  ins: Instrument;
  range: Range;
  detail: DetailState | null;
  canFlip: boolean;
  flipped: boolean;
  onFlip: () => void;
  asAmount: boolean;
  now: number;
  text: Catalog;
}

function Row({ ins: raw, range, detail, canFlip, flipped, onFlip, asAmount, now, text }: RowProps) {
  const ins = flipped ? invert(raw) : raw;
  const s = series(ins, range, detail, flipped);
  const up = (s.pct ?? 0) >= 0;
  const open = trading(ins, now);
  return (
    <div className="mk-row">
      {canFlip ? (
        <button type="button" className="mk-flip" onClick={onFlip} aria-label={text.quote.flip}>
          {text.quote.flipMark}
        </button>
      ) : (
        <span
          className={open ? "mk-state open" : "mk-state"}
          title={open ? text.quote.trading : text.quote.closed}
        />
      )}
      <span className="mk-name">{canFlip && ins.pair ? pairLabel(ins.pair) : ins.name}</span>
      <LineChart
        className={`spark ${up ? "up" : "down"}${s.loading ? " loading" : ""}`}
        lines={[{ points: s.points }]}
        base={s.base ?? undefined}
      />
      <span className="num">{formatPrice(ins.price, text.locale)}</span>
      <span className={`chg ${s.pct === null ? "" : up ? "up" : "down"}`}>
        {formatChange(asAmount ? s.change : s.pct, asAmount, text.locale)}
      </span>
    </div>
  );
}

interface RangeSwitchProps {
  range: Range;
  onPick: (r: Range) => void;
  text: Catalog;
}

function RangeSwitch({ range, onPick, text }: RangeSwitchProps) {
  return (
    <div className="mk-ranges">
      {ranges.map((r) => (
        <button key={r} type="button" className={r === range ? "on" : ""} onClick={() => onPick(r)}>
          {r === "All" ? text.quote.all : r}
        </button>
      ))}
    </div>
  );
}

// Markets lists instruments: a range switch when daily bars are bound, a
// switch between the change in percent and as an amount, and a flip per row
// for currency pairs.
function Markets({ inputs, options, now, text, detail }: WidgetProps<Options>) {
  const [range, setRange] = useState<Range>("1D");
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const [asAmount, setAsAmount] = useState(false);
  const input = inputs.data;
  if (!input) return null;
  const items = kindData(input, "homedash.quote")?.items ?? [];
  const history = options.history;
  const flip = (id: string) =>
    setFlipped((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <div className="markets">
      <Updated input={input} now={now} text={text} />
      <div className="mk-head">
        {history && <RangeSwitch range={range} onPick={setRange} text={text} />}
        <button
          type="button"
          className="mk-unit"
          onClick={() => setAsAmount((a) => !a)}
          aria-label={text.quote.unit}
        >
          {asAmount ? text.quote.amountMark : text.quote.pctMark}
        </button>
      </div>
      <ScrollList text={text} className="mk-rows">
        {items.map((ins) => (
          <Row
            key={ins.id}
            ins={ins}
            range={range}
            detail={history && range !== "1D" && range !== "1W" ? detail(history, ins.id) : null}
            canFlip={options.pairs && ins.pair !== null}
            flipped={flipped.has(ins.id)}
            onFlip={() => flip(ins.id)}
            asAmount={asAmount}
            now={now}
            text={text}
          />
        ))}
      </ScrollList>
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const markets = defineWidget({
  type: "markets",
  sizes: ["medium", "large"],
  inputs: { data: "homedash.quote" },
  parseOptions,
  Component: Markets,
});
