import type { ChartSpec } from "../chart/types";
import { type Catalog, fill } from "../i18n/catalog";
import { clock, isoDate } from "../i18n/time";
import type { Bar } from "../kinds/bars";
import type { Instrument } from "../kinds/quote";
import { formatChange, formatPrice, formatVolume, priceStep } from "../market/format";
import { pct } from "../market/quote";
import { type Range, rangeStart } from "../market/range";
import { weeklyBars, weekOf } from "../market/weekly";
import type { Overlays, Reading, Style, ViewDefinition } from "../views/types";

export type Intraday = "1D" | "1W";
export const isIntraday = (r: Range): r is Intraday => r === "1D" || r === "1W";

// Picture is a chart with the text for each of its times.
export interface Picture {
  spec: ChartSpec;
  title: (index: number) => string;
  readings: (index: number) => Reading[];
}

// moment is an instant in the exchange's zone.
export const moment = (iso: string, ins: Instrument, locale: string) =>
  `${isoDate(Date.parse(iso), ins.timezone)} ${clock(iso, locale, ins.timezone)}`;

// intradayPicture is the quote's own price line: today's session against
// the previous close, or the week against its first price.
export function intradayPicture(ins: Instrument, range: Intraday, text: Catalog): Picture {
  const { points } = range === "1D" ? ins.spark : ins.week;
  const times = points.map(([t]) => t);
  const values = points.map(([, v]) => v);
  const base = range === "1D" ? ins.previous_close : (values.find((v) => v !== null) ?? null);
  const color = (pct(ins.price, base) ?? 0) >= 0 ? "rise" : "fall";
  return {
    spec: {
      times,
      intraday: true,
      timeZone: ins.timezone,
      locale: text.locale,
      panes: [
        {
          share: 1,
          series: [{ kind: "line", values, color, width: 2 }],
          format: (v) => formatPrice(v, text.locale),
          step: priceStep(values),
          base: base ?? undefined,
        },
      ],
      window: { key: `${ins.id}/${range}`, from: 0, to: times.length - 1 },
    },
    title: (i) => moment(times[i] ?? "", ins, text.locale),
    readings: (i) => {
      const v = values[i] ?? null;
      return [
        { label: text.market.last, value: formatPrice(v, text.locale) },
        { label: text.market.change, value: formatChange(pct(v, base), false, text.locale) },
      ];
    },
  };
}

function barReadings(bars: readonly Bar[], i: number, text: Catalog): Reading[] {
  const b = bars[i];
  if (!b) return [];
  const price = (v: number | null) => formatPrice(v, text.locale);
  const change = pct(b.close, bars[i - 1]?.close ?? null);
  return [
    ...(b.open === null ? [] : [{ label: text.market.o, value: price(b.open) }]),
    { label: text.market.h, value: price(b.high) },
    { label: text.market.l, value: price(b.low) },
    { label: text.market.c, value: price(b.close) },
    { label: text.market.change, value: formatChange(change, false, text.locale) },
    ...(b.volume === null
      ? []
      : [{ label: text.market.v, value: formatVolume(b.volume, text.locale) }]),
  ];
}

export interface BarsOptions {
  ins: Instrument;
  days: readonly Bar[]; // with the day in progress, at least one
  range: Exclude<Range, Intraday>;
  weekly: boolean;
  view: ViewDefinition;
  style: Style;
  overlays: Overlays;
  text: Catalog;
}

// barsPicture is a view over daily or weekly bars. Every bar is drawn and
// computed from; the range only says which part is shown first.
export function barsPicture(o: BarsOptions): Picture {
  const { ins, days, range, weekly, view, style, overlays, text } = o;
  const bars = weekly ? weeklyBars(days) : days;
  const drawing = view.draw({ bars, style, overlays, text });
  const start = rangeStart(days.at(-1)?.id ?? "", range);
  const first = start && weekly ? weekOf(start) : start;
  const from = first === null ? 0 : bars.findIndex((b) => b.id >= first);
  return {
    spec: {
      times: bars.map((b) => b.id),
      intraday: false,
      timeZone: ins.timezone,
      locale: text.locale,
      panes: drawing.panes,
      window: { key: `${ins.id}/${range}/${weekly}`, from, to: bars.length - 1 },
    },
    title: (i) => {
      const id = bars[i]?.id ?? "";
      return weekly ? fill(text.market.weekOf, { date: id }) : id;
    },
    readings: (i) => [...barReadings(bars, i, text), ...drawing.readings(i)],
  };
}
