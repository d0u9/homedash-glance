import { type ComponentType, createElement, type ReactNode } from "react";
import type { BindingResult } from "../binding/resolve";
import type { Catalog } from "../i18n/catalog";
import type { KindId, Kinds } from "../kinds";

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

// InputKinds names, for each input, the kind its source must serve, or
// null when the input takes any value (a path into any source).
export type InputKinds = Readonly<Record<string, KindId | null>>;

// RenderContext is what every widget gets besides its inputs and options.
export interface RenderContext {
  now: number; // server-corrected clock in ms, for widgets that show "today"
  text: Catalog;
}

export interface WidgetProps<TOptions> extends RenderContext {
  inputs: Readonly<Record<string, BindingResult>>;
  options: TOptions;
}

// WidgetDefinition is one widget kind: the kinds its inputs accept, how it
// reads its options, and the component that renders them. A widget only
// renders what it is given; it never reads the store or fetches.
export interface WidgetDefinition<TOptions> {
  type: string;
  inputs: InputKinds;
  // parseOptions reports errors in the page's language, from text.
  parseOptions: (raw: Readonly<Record<string, unknown>>, text: Catalog) => Parsed<TOptions>;
  Component: ComponentType<WidgetProps<TOptions>>;
}

// RegisteredWidget hides each definition's option type so one registry can
// hold every kind.
export interface RegisteredWidget {
  type: string;
  inputs: InputKinds;
  render: (
    rawOptions: Readonly<Record<string, unknown>>,
    inputs: Readonly<Record<string, BindingResult>>,
    ctx: RenderContext,
  ) => Parsed<ReactNode>;
}

export function defineWidget<T>(def: WidgetDefinition<T>): RegisteredWidget {
  return {
    type: def.type,
    inputs: def.inputs,
    render: (raw, inputs, ctx) => {
      const opts = def.parseOptions(raw, ctx.text);
      if (!opts.ok) return opts;
      return {
        ok: true,
        value: createElement(def.Component, { inputs, options: opts.value, ...ctx }),
      };
    },
  };
}

// kindData is an input's value as its kind's data. The host binds the
// input only to a source that declares that kind, and the backend has
// checked the data against the kind's contract.
export function kindData<K extends KindId>(input: BindingResult, _kind: K): Kinds[K] | undefined {
  return input.hasValue ? (input.value as Kinds[K]) : undefined;
}
