import { calendar } from "./calendar";
import { floorplan } from "./floorplan";
import { json } from "./json";
import { markets } from "./markets";
import { metric } from "./metric";
import { news } from "./news";
import { placeholder } from "./placeholder";
import { sensors } from "./sensors";
import { servers } from "./servers";
import type { RegisteredWidget } from "./types";
import { weather } from "./weather";

export type WidgetRegistry = ReadonlyMap<string, RegisteredWidget>;
export function builtins() {
  const widgets = new Map<string, RegisteredWidget>();
  for (const w of [
    metric,
    json,
    calendar,
    weather,
    markets,
    news,
    sensors,
    servers,
    floorplan,
    placeholder,
  ]) {
    if (widgets.has(w.type)) throw Error("duplicate built-in " + w.type);
    widgets.set(w.type, w);
  }
  return widgets;
}
