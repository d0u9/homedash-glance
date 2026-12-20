import type { MarketsSpec } from "../config/types";
import type { Category } from "../kinds/quote";
import { elder } from "./elder";
import { price } from "./price";
import type { ViewDefinition } from "./types";

type Views = readonly [ViewDefinition, ...ViewDefinition[]];

// The only list of views. The first is the default, offered for every
// instrument.
export const views: Views = [price, elder];

// viewsFor are the views offered for a category: the default one, and each
// other that markets.views does not keep to other categories.
export function viewsFor(category: Category, limits: MarketsSpec["views"] = {}): Views {
  const [first, ...rest] = views;
  return [first, ...rest.filter((v) => limits[v.id]?.includes(category) ?? true)];
}

// badLimits are the names in markets.views that are no view it can limit.
export function badLimits(limits: MarketsSpec["views"] = {}): string[] {
  const [, ...rest] = views;
  return Object.keys(limits).filter((id) => !rest.some((v) => v.id === id));
}

export function viewFor(id: string | null, offered: Views): ViewDefinition {
  return offered.find((v) => v.id === id) ?? offered[0];
}
