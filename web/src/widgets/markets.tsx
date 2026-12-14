import { LineChart } from "../chart/LineChart";
import type { Catalog } from "../i18n/catalog";
import type { Instrument } from "../kinds/quote";
import { changePct, formatChange, formatPrice, trading } from "../market/quote";
import { InputStatus } from "./InputStatus";
import { defineWidget, kindData, type WidgetProps } from "./types";

function Row({ ins, now, text }: { ins: Instrument; now: number; text: Catalog }) {
  const pct = changePct(ins);
  const up = (pct ?? 0) >= 0;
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
      <span className="num">{formatPrice(ins.price, text.locale)}</span>
      <span className={`chg ${up ? "up" : "down"}`}>{formatChange(pct, text.locale)}</span>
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
