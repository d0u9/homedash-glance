// Public configuration as the snapshot delivers it (architecture §6.5).
// Values come from the user's file; the frontend validates what the
// backend does not (widget types, options, transforms, views).

import type { WidgetSize } from "../dashboard/page";

// Translations are a deployment's own tables: locale, then text as written, then
// the text in that language (client.translations of homedash.config).
export type Translations = Readonly<Record<string, Readonly<Record<string, string>>>>;

export type TransformSpec =
  { type: "number" } | { type: "scale"; factor: number } | { type: "offset"; value: number };

export interface BindingSpec {
  source: string;
  path?: string;
  observed_at_path?: string;
  transforms?: unknown[]; // checked by the binding resolver
}

export interface WidgetSpec {
  type: string;
  title?: string;
  size: WidgetSize;
  phone_order?: number; // the place on a phone, from 1; without one, after those
  options?: Record<string, unknown>;
  bindings?: Record<string, BindingSpec>;
}

export interface PageSpec {
  widgets: WidgetSpec[];
}

// MarketsSpec names the site that shows an instrument in full. Without url
// nothing links there.
export interface MarketsSpec {
  url?: string;
}

export interface DashboardSpec {
  title?: string;
  idle_return: number; // seconds; 0: never
  pages?: PageSpec[];
  routes?: Record<string, { pages: PageSpec[] }>; // served at /<name>
}
