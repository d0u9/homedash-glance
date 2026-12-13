import { calendar } from "./calendar";
import { floorplan } from "./floorplan";
import { json } from "./json";
import { markets } from "./markets";
import { metric } from "./metric";
import { sensors } from "./sensors";
import type { RegisteredWidget } from "./types";
import { weather } from "./weather";

// The only list of widget kinds. Adding a kind is one file plus one entry.
export const widgetKinds: readonly RegisteredWidget[] = [
  metric,
  json,
  calendar,
  weather,
  markets,
  sensors,
  floorplan,
];

export const widgetRegistry: ReadonlyMap<string, RegisteredWidget> = new Map(
  widgetKinds.map((w) => [w.type, w]),
);
