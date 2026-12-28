import { createContext, useContext, useState } from "react";
import { LineChart } from "../chart/LineChart";
import type { Point } from "../chart/scale";
import { ChangeMark } from "../components/ChangeMark";
import { NoPriceMark } from "../components/NoPriceMark";
import { OpenMark } from "../components/OpenMark";
import { RangeSwitch } from "../components/RangeSwitch";
import { Segmented } from "../components/Segmented";
import { SwapButton } from "../components/SwapButton";
import type { DetailState } from "../data/details";
import { type Catalog, fill, nameOf } from "../i18n/catalog";
import type { HomedashBars } from "../kinds/bars";
import type { Instrument } from "../kinds/quote";
import { directionOf, formatChange, formatPrice } from "../market/format";
import {
  changePct,
  delta,
  inverse,
  invert,
  pairLabel,
  pct,
  sessionSpan,
  trading,
} from "../market/quote";
import { type Range, rangeCloses, seriesPoints } from "../market/range";
import { InputStatus, Updated } from "./InputStatus";
import { ScrollList } from "./ScrollList";
import { defineWidget, kindData, type Parsed, type WidgetProps } from "./types";

// MarketsSite is the address of the site that shows instruments in full
// (markets.url); undefined when none is configured, and nothing links then.
export const MarketsSite = createContext<string | undefined>(undefined);

// siteHref is the site's list, or one instrument on it: homedash.config
// version 1, vectors.json#/markets_site.
export const siteHref = (site: string, id = "") => `${site}#/${id}`;

interface Options {
  pairs: boolean; // rows are currency pairs and can be flipped
}

function parseOptions(raw: Readonly<Record<string, unknown>>, text: Catalog): Parsed<Options> {
  const { pairs = false, ...unknown } = raw;
  const name = Object.keys(unknown)[0];
  if (name) return { ok: false, error: fill(text.option.unknown, { name }) };
  if (typeof pairs !== "boolean")
    return { ok: false, error: fill(text.option.boolean, { name: "pairs" }) };
  return { ok: true, value: { pairs } };
}

interface Series {
  points: Point[];
  spanX?: readonly [number, number]; // the whole session, of which points are the part so far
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
    const points = seriesPoints(ins.week);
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
    const points = seriesPoints(ins.spark);
    return {
      points,
      spanX: sessionSpan(ins, points),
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
  const change = asAmount ? s.change : s.pct;
  const way = directionOf(change, asAmount);
  const priced = raw.price !== null; // a flip loses a rate of 0, and must stay possible
  const site = useContext(MarketsSite);
  const name = canFlip && ins.pair ? pairLabel(ins.pair) : nameOf(ins.name, text);
  return (
    <div className={priced ? "mk-row" : "mk-row unpriced"}>
      <span className="mk-title">
        <span className="mk-lead">
          {!priced && <NoPriceMark text={text} />}
          {priced && canFlip && <SwapButton className="mk-flip" onSwap={onFlip} text={text} />}
          {priced && !canFlip && <OpenMark open={trading(ins, now)} text={text} />}
        </span>
        {site ? (
          <a className="mk-name" href={siteHref(site, ins.id)}>
            {name}
          </a>
        ) : (
          <span className="mk-name">{name}</span>
        )}
      </span>
      <LineChart
        className={`spark ${way ?? ""}${s.loading ? " loading" : ""}`}
        lines={[{ points: priced ? s.points : [] }]}
        spanX={s.spanX}
        base={priced ? (s.base ?? undefined) : undefined}
      />
      <span className="num">{formatPrice(ins.price, text.locale)}</span>
      <span className={way ? `chg ${way}` : "chg"}>
        {way && <ChangeMark way={way} text={text} />}
        {formatChange(change, asAmount, text.locale)}
      </span>
    </div>
  );
}

// units are the ways a row shows its change.
const units = ["percent", "amount"] as const;
type Unit = (typeof units)[number];

// Markets lists instruments: a range switch when daily bars are bound, a
// switch between the change in percent and as an amount, and a flip per row
// for currency pairs.
function Markets({ inputs, options, now, text, detail, detailOf }: WidgetProps<Options>) {
  const [range, setRange] = useState<Range>("1D");
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) =>
    setFlipped((s) => new Set(s.has(id) ? [...s].filter((x) => x !== id) : [...s, id]));
  const site = useContext(MarketsSite);
  const [unit, setUnit] = useState<Unit>("percent");
  const input = inputs.data;
  if (!input) return null;
  const items = kindData(input, "homedash.quote")?.items ?? [];
  const history = detailOf("homedash.bars");
  return (
    <div className={options.pairs ? "markets pairs" : "markets"}>
      <Updated input={input} now={now} text={text} />
      <div className="mk-head">
        {history && (
          <RangeSwitch className="mk-ranges" value={range} onPick={setRange} text={text} />
        )}
        <Segmented
          className="mk-unit"
          options={units}
          value={unit}
          onPick={setUnit}
          label={(u) => (u === "amount" ? text.quote.amountMark : text.quote.pctMark)}
          describe={(u) => (u === "amount" ? text.quote.asAmount : text.quote.asPercent)}
        />
        {site && (
          <a className="mk-all" href={siteHref(site)}>
            {text.market.allMarkets}
          </a>
        )}
      </div>
      <ScrollList text={text} className="mk-rows">
        {items.map((ins) => (
          <Row
            key={ins.id}
            ins={ins}
            range={range}
            detail={
              history && ins.price !== null && range !== "1D" && range !== "1W"
                ? detail(history, ins.id)
                : null
            }
            canFlip={options.pairs && ins.pair !== null}
            flipped={flipped.has(ins.id)}
            onFlip={() => flip(ins.id)}
            asAmount={unit === "amount"}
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
