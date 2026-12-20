import type { Color, Pane, Series } from "../chart/types";
import type { Bar } from "../kinds/bars";
import { formatPrice, priceStep } from "../market/format";
import { ema, type Macd } from "../market/indicators";
import type { Overlay, Reading, ViewInput } from "./types";

// Parts are the panes and lines views are put together from.

export const closes = (bars: readonly Bar[]) => bars.map((b) => b.close);

// Averages are the moving averages with a switch; a new one is one entry.
export const averages = [
  { id: "ema5", label: "EMA5", n: 5 },
  { id: "ema26", label: "EMA26", n: 26 },
  { id: "ema120", label: "EMA120", n: 120 },
] as const satisfies readonly { id: Overlay & Color; label: string; n: number }[];

export interface Part {
  pane: Pane;
  readings: (index: number) => Reading[];
}

// pricePane draws the bars in the page's style, with the averages that are
// on and a view's own lines. colors, where given, colour each bar.
export function pricePane(
  { bars, style, overlays, text }: ViewInput,
  colors?: readonly Color[],
  own: readonly { label: string; color: Color; values: (number | null)[] }[] = [],
): Part {
  const price = closes(bars);
  const main: Series =
    style === "candles"
      ? { kind: "candles", bars, colors }
      : { kind: "line", values: price, color: "text", colors, width: 2 };
  const lines = [
    ...averages
      .filter((a) => overlays[a.id])
      .map((a) => ({ label: a.label, color: a.id, values: ema(price, a.n) })),
    ...own,
  ];
  const format = (v: number) => formatPrice(v, text.locale);
  return {
    pane: {
      share: 1,
      series: [main, ...lines.map((l) => ({ kind: "line" as const, ...l }))],
      format,
      step: priceStep(price),
    },
    readings: (i) =>
      lines.map((l) => ({
        label: l.label,
        value: formatPrice(l.values[i] ?? null, text.locale),
        color: l.color,
      })),
  };
}

// macdPane draws the MACD histogram, and its two lines when asked.
export function macdPane(
  { histogram, macd, signal }: Macd,
  colors: readonly Color[],
  show: { histogram: boolean; lines: boolean },
  { text }: ViewInput,
): Part {
  const series: Series[] = [];
  const read: { label: string; values: (number | null)[]; color?: Color }[] = [];
  if (show.lines) {
    series.push(
      { kind: "line", values: macd, color: "text" },
      { kind: "line", values: signal, color: "signal" },
    );
    read.push(
      { label: text.market.macd, values: macd },
      { label: text.market.signal, values: signal, color: "signal" },
    );
  }
  if (show.histogram) {
    series.unshift({ kind: "histogram", values: histogram, colors });
    read.push({ label: text.market.histogram, values: histogram });
  }
  const format = (v: number | null) => formatPrice(v, text.locale);
  return {
    pane: { share: show.lines ? 0.45 : 0.25, series, format, step: priceStep(macd) },
    readings: (i) =>
      read.map((r) => ({ label: r.label, value: format(r.values[i] ?? null), color: r.color })),
  };
}
