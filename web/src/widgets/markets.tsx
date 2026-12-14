import { LineChart } from "../chart/LineChart";
import type { Catalog } from "../i18n/catalog";
import type { Instrument } from "../kinds/quote";
import { InputStatus } from "./InputStatus";
import { defineWidget, kindData, type WidgetProps } from "./types";

// changePct is the change from the previous close in percent, or null.
export function changePct(ins: Instrument): number | null {
  const { price, previous_close: base } = ins;
  if (price === null || base === null || base === 0) return null;
  return ((price - base) / base) * 100;
}

// trading reports whether now falls in the instrument's session.
export function trading(ins: Instrument, now: number): boolean {
  const s = ins.session;
  return s !== null && Date.parse(s.start) <= now && now < Date.parse(s.end);
}

function Row({ ins, now, text }: { ins: Instrument; now: number; text: Catalog }) {
  const pct = changePct(ins);
  const up = (pct ?? 0) >= 0;
  const price = new Intl.NumberFormat(text.locale, {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  });
  const signed = new Intl.NumberFormat(text.locale, {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
    signDisplay: "exceptZero",
  });
  return (
    <div className="mk-row">
      <span className="mk-name">
        {ins.name}
        {trading(ins, now) && <span className="dot" title={text.quote.trading} />}
      </span>
      <LineChart
        className={`spark ${up ? "up" : "down"}`}
        lines={[{ points: ins.spark.points.map(([t, v]) => [Date.parse(t), v] as const) }]}
        base={ins.previous_close ?? undefined}
      />
      <span className="num">{ins.price === null ? "–" : price.format(ins.price)}</span>
      <span className={`chg ${up ? "up" : "down"}`}>
        {pct === null ? "–" : `${signed.format(pct)}%`}
      </span>
    </div>
  );
}

function Markets({ inputs, now, text }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const items = kindData(input, "homedash.quote")?.items ?? [];
  return (
    <div className="markets">
      {items.map((ins) => (
        <Row key={ins.id} ins={ins} now={now} text={text} />
      ))}
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const markets = defineWidget({
  type: "markets",
  sizes: ["medium", "large"],
  inputs: { data: "homedash.quote" },
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Markets,
});
