import { type ComponentType, createElement, type ReactNode } from "react";
import type { BindingResult } from "../binding/resolve";
import type { WidgetSize } from "../dashboard/page";
import type { DetailState } from "../data/details";
import type { Catalog } from "../i18n/catalog";
import type { KindId, Kinds } from "../kinds";

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

// InputKinds names, for each input, the kind its source must serve, or
// null when the input takes any value (a path into any source).
export type InputKinds<K extends string = KindId> = Readonly<Record<string, K | null>>;

// RenderContext is what every widget gets besides its inputs and options.
export interface RenderContext {
  now: number; // server-corrected clock in ms, for widgets that show "today"
  text: Catalog;
  size: WidgetSize; // the size this card has on its page
  // detail reads a detail resource, such as an instrument's bars; the
  // host fetches it and renders again when it arrives.
  detail: (name: string, key: string) => DetailState;
  // detailOf names the detail that serves a contract, if one is configured: for the items of an
  // input, when it is named.
  detailOf: (contract: string, input?: string) => string | undefined;
}

export interface WidgetProps<TOptions> extends RenderContext {
  inputs: Readonly<Record<string, BindingResult>>;
  options: TOptions;
}

// WidgetDefinition is one widget kind: the kinds its inputs accept, how it
// reads its options, and the component that renders them. A widget only
// renders what it is given; it never reads the store or fetches.
export interface WidgetDefinition<TOptions, K extends string = KindId> {
  type: string;
  inputs: InputKinds<K>;
  // sizes the widget is designed for; the host refuses any other.
  sizes: readonly WidgetSize[];
  // optional inputs may be left unbound; the widget then gets no value.
  optional?: readonly string[];
  // parseOptions reports errors in the page's language, from text.
  parseOptions: (raw: Readonly<Record<string, unknown>>, text: Catalog) => Parsed<TOptions>;
  Component: ComponentType<WidgetProps<TOptions>>;
}

// RegisteredWidget hides each definition's option type so one registry can
// hold every kind.
export interface RegisteredWidget<K extends string = string> {
  type: string;
  inputs: InputKinds<K>;
  sizes: readonly WidgetSize[];
  optional: readonly string[];
  render: (
    rawOptions: Readonly<Record<string, unknown>>,
    inputs: Readonly<Record<string, BindingResult>>,
    ctx: RenderContext,
  ) => Parsed<ReactNode>;
}

export function defineWidget<T>(def: WidgetDefinition<T>): RegisteredWidget<KindId> {
  return registerWidget(def);
}

export function registerWidget<T, K extends string>(
  def: WidgetDefinition<T, K>,
): RegisteredWidget<K> {
  return {
    type: def.type,
    inputs: def.inputs,
    sizes: def.sizes,
    optional: def.optional ?? [],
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
