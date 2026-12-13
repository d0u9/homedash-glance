import { type ComponentType, createElement, type ReactNode } from "react";
import type { BindingResult } from "../binding/resolve";

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export interface WidgetProps<TOptions> {
  inputs: Readonly<Record<string, BindingResult>>;
  options: TOptions;
  now: number; // server-corrected clock in ms, for widgets that show "today"
}

// WidgetDefinition is one widget kind: the bindings it needs, how it reads
// its options, and the component that renders them. A widget only renders
// what it is given; it never reads the store or fetches.
export interface WidgetDefinition<TOptions> {
  type: string;
  inputs: readonly string[];
  parseOptions: (raw: Readonly<Record<string, unknown>>) => Parsed<TOptions>;
  Component: ComponentType<WidgetProps<TOptions>>;
}

// RegisteredWidget hides each definition's option type so one registry can
// hold every kind.
export interface RegisteredWidget {
  type: string;
  inputs: readonly string[];
  render: (
    rawOptions: Readonly<Record<string, unknown>>,
    inputs: Readonly<Record<string, BindingResult>>,
    now: number,
  ) => Parsed<ReactNode>;
}

export function defineWidget<T>(def: WidgetDefinition<T>): RegisteredWidget {
  return {
    type: def.type,
    inputs: def.inputs,
    render: (raw, inputs, now) => {
      const opts = def.parseOptions(raw);
      if (!opts.ok) return opts;
      return {
        ok: true,
        value: createElement(def.Component, { inputs, options: opts.value, now }),
      };
    },
  };
}
