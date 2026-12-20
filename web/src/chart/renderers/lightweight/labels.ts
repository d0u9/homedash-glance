import type { ISeriesApi, ISeriesPrimitive, SeriesType, Time } from "lightweight-charts";
import { ticks } from "../../scale";
import type { Pane, Theme } from "../../types";

// insideLabels writes a pane's price labels on the plot, at its left edge,
// each on its own grid line. The library can only put them beside the plot.
export function insideLabels(
  series: ISeriesApi<SeriesType>,
  pane: Pane,
  theme: Theme,
): ISeriesPrimitive<Time> {
  const rows = (height: number) => {
    const [top, bottom] = [series.coordinateToPrice(0), series.coordinateToPrice(height)];
    if (top === null || bottom === null) return [];
    return ticks([bottom, top], Math.max(2, Math.floor(height / 40))).flatMap((v) => {
      const y = series.priceToCoordinate(v);
      return y === null ? [] : [{ y: Math.round(y) + 0.5, label: pane.format(v) }];
    });
  };
  const view = (
    zOrder: "bottom" | "top",
    draw: (c: CanvasRenderingContext2D, w: number, h: number) => void,
  ) => ({
    zOrder: () => zOrder,
    renderer: () => ({
      draw: (target: Parameters<Draw>[0]) =>
        target.useMediaCoordinateSpace(({ context, mediaSize }) =>
          draw(context, mediaSize.width, mediaSize.height),
        ),
    }),
  });
  const lines = view("bottom", (c, width, height) => {
    c.strokeStyle = theme("grid");
    c.lineWidth = 1;
    c.beginPath();
    for (const { y } of rows(height)) {
      c.moveTo(0, y);
      c.lineTo(width, y);
    }
    c.stroke();
  });
  const labels = view("top", (c, _, height) => {
    c.font = `10px ${getComputedStyle(document.body).fontFamily}`;
    c.textBaseline = "bottom";
    c.lineJoin = "round";
    c.lineWidth = 3;
    c.strokeStyle = theme("card"); // an outline keeps a label legible over a candle
    c.fillStyle = theme("muted");
    for (const { y, label } of rows(height)) {
      const under = y < 14 ? 14 : 0; // no room above the line
      c.strokeText(label, 4, y - 1 + under);
      c.fillText(label, 4, y - 1 + under);
    }
  });
  return { paneViews: () => [lines, labels] };
}

type View = NonNullable<ReturnType<NonNullable<ISeriesPrimitive<Time>["paneViews"]>>>[number];
type Draw = NonNullable<ReturnType<View["renderer"]>>["draw"];
