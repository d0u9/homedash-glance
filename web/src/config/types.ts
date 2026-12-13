// Public configuration as the snapshot delivers it (architecture §6.5).
// Values come from the user's file; the frontend validates what the
// backend does not (widget types, options, transforms, views).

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
  width?: number;
  options?: Record<string, unknown>;
  bindings?: Record<string, BindingSpec>;
  open?: { view: string; key?: string };
}

export interface DashboardSpec {
  title?: string;
  columns: number;
  widgets?: WidgetSpec[];
}
