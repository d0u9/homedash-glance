import { json } from "./json";
import { metric } from "./metric";
import type { RegisteredWidget } from "./types";

// The only list of widget kinds. Adding a kind is one file plus one entry.
export const widgetKinds: readonly RegisteredWidget[] = [metric, json];

export const widgetRegistry: ReadonlyMap<string, RegisteredWidget> = new Map(
  widgetKinds.map((w) => [w.type, w]),
);
