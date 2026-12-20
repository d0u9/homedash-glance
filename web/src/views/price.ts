import type { Pane } from "../chart/types";
import { formatVolume } from "../market/format";
import { macd } from "../market/indicators";
import { closes, macdPane, pricePane } from "./parts";
import type { ViewDefinition, ViewInput } from "./types";

function volumePane({ bars, text }: ViewInput): Pane {
  return {
    share: 0.2,
    series: [
      {
        kind: "histogram",
        values: bars.map((b) => b.volume),
        colors: bars.map((b) => ((b.close ?? 0) >= (b.open ?? 0) ? "rise" : "fall")),
      },
    ],
    format: (v) => formatVolume(v, text.locale),
    step: 1,
  };
}

// price shows the bars, their volume where it is counted, and on request
// the MACD histogram.
export const price: ViewDefinition = {
  id: "price",
  label: (text) => text.market.price,
  defaults: { ema5: false, ema26: false, ema120: false, histogram: false },
  intraday: true,
  draw(input) {
    const main = pricePane(input);
    const parts = [main];
    if (input.overlays.histogram) {
      const m = macd(closes(input.bars));
      const colors = m.histogram.map((v) => ((v ?? 0) >= 0 ? "rise" : "fall"));
      parts.push(macdPane(m, colors, { histogram: true, lines: false }, input));
    }
    const panes = parts.map((p) => p.pane);
    if (input.bars.some((b) => b.volume !== null)) panes.splice(1, 0, volumePane(input));
    return { panes, readings: (i) => parts.flatMap((p) => p.readings(i)) };
  },
};
