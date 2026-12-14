import { registerWidget, type WidgetDefinition } from "../widgets/types";

export type { Parsed, RenderContext, WidgetProps } from "../widgets/types";

// The loader verifies the deployment's namespace at bootstrap.
export function defineWidget<T>(definition: WidgetDefinition<T, `${string}.${string}`>) {
  return registerWidget(definition);
}
