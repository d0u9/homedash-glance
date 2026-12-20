import type { Color } from "../chart/types";
import { ema, type Impulse, impulse, macd } from "../market/indicators";
import { closes, macdPane, pricePane } from "./parts";
import type { ViewDefinition } from "./types";

const colorOf: Record<Impulse, Color> = { bullish: "rise", bearish: "fall", neutral: "neutral" };

// elder shows the Elder Impulse: each bar coloured by whether the trend
// (EMA 13) and the momentum (MACD histogram) agree.
export const elder: ViewDefinition = {
  id: "elder",
  label: (text) => text.market.elder,
  defaults: { ema5: false, ema26: false, ema120: false, histogram: true },
  intraday: false,
  draw(input) {
    const { text, bars, overlays } = input;
    const trend = ema(closes(bars), 13);
    const m = macd(closes(bars));
    const states = impulse(trend, m.histogram);
    const colors = states.map((s): Color => (s ? colorOf[s] : "muted"));
    const main = pricePane(input, colors, [{ label: "EMA13", color: "ema13", values: trend }]);
    const momentum = macdPane(m, colors, { histogram: overlays.histogram, lines: true }, input);
    return {
      panes: [main.pane, momentum.pane],
      readings: (i) => {
        const s = states[i];
        const state = s
          ? { label: text.market.impulse, value: text.market[s], color: colorOf[s] }
          : { label: text.market.impulse, value: "–" };
        return [state, ...main.readings(i), ...momentum.readings(i)];
      },
    };
  },
};
