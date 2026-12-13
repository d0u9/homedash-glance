import { InputStatus } from "./InputStatus";
import { Sparkline } from "./Sparkline";
import { isRecord } from "./time";
import { defineWidget, type Parsed, type WidgetProps } from "./types";

// Shape from docs/topics.md §3.
interface Instrument {
  name: string;
  currency: string;
  price: number | null;
  previous_close: number | null;
  change_pct: number | null;
  trading: boolean;
  spark: [number, number][];
}

interface MarketsOptions {
  ids: string[]; // the watchlist, in display order
}

function parseOptions(raw: Readonly<Record<string, unknown>>): Parsed<MarketsOptions> {
  const { ids } = raw;
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === "string")) {
    return { ok: false, error: "options.ids must be a non-empty list of instrument IDs" };
  }
  return { ok: true, value: { ids } };
}

const price = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});
const pct = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
  signDisplay: "exceptZero",
});

function Row({ id, ins }: { id: string; ins?: Instrument }) {
  if (!ins) {
    return (
      <div className="mk-row">
        <span>{id}</span>
        <span className="status missing">no such instrument</span>
      </div>
    );
  }
  const up = (ins.change_pct ?? 0) >= 0;
  return (
    <div className="mk-row">
      <span className="mk-name">
        {ins.name}
        {ins.trading && <span className="dot" title="trading" />}
      </span>
      <Sparkline points={ins.spark ?? []} base={ins.previous_close ?? undefined} up={up} />
      <span className="num">{ins.price === null ? "–" : price.format(ins.price)}</span>
      <span className={`chg ${up ? "up" : "down"}`}>
        {ins.change_pct === null ? "–" : `${pct.format(ins.change_pct)}%`}
      </span>
    </div>
  );
}

function Markets({ inputs, options }: WidgetProps<MarketsOptions>) {
  const input = inputs.data;
  if (!input) return null;
  const v = input.hasValue && isRecord(input.value) ? input.value : undefined;
  const all = isRecord(v?.instruments) ? (v.instruments as Record<string, Instrument>) : undefined;
  return (
    <div className="markets">
      {all && options.ids.map((id) => <Row key={id} id={id} ins={all[id]} />)}
      <InputStatus input={input} />
    </div>
  );
}

export const markets = defineWidget({
  type: "markets",
  inputs: ["data"],
  parseOptions,
  Component: Markets,
});
