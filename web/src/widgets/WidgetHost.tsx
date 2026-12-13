import { Component, type ReactNode } from "react";
import { type BindingResult, resolveBinding } from "../binding/resolve";
import type { WidgetSpec } from "../config/types";
import type { SourceDTO } from "../data/protocol";
import { widgetRegistry } from "./registry";

interface HostProps {
  spec: WidgetSpec;
  sources: Readonly<Record<string, SourceDTO>>;
  serverNow: number;
}

// WidgetHost looks up the widget kind, resolves its bindings and renders it
// inside its own error boundary. Configuration errors show in the card.
export function WidgetHost({ spec, sources, serverNow }: HostProps) {
  return (
    <section className="card" style={{ gridColumn: `span ${spec.width ?? 1}` }}>
      {spec.title && <h2>{spec.title}</h2>}
      <Boundary>{renderWidget(spec, sources, serverNow)}</Boundary>
    </section>
  );
}

function renderWidget(
  spec: WidgetSpec,
  sources: HostProps["sources"],
  serverNow: number,
): ReactNode {
  const def = widgetRegistry.get(spec.type);
  if (!def) return <ConfigError message={`unknown widget type "${spec.type}"`} />;
  const inputs: Record<string, BindingResult> = {};
  for (const name of def.inputs) {
    const b = spec.bindings?.[name];
    if (!b) return <ConfigError message={`bindings.${name} is required`} />;
    inputs[name] = resolveBinding(b, sources[b.source], serverNow);
  }
  const r = def.render(spec.options ?? {}, inputs, serverNow);
  return r.ok ? r.value : <ConfigError message={r.error} />;
}

function ConfigError({ message }: { message: string }) {
  return <p className="config-error">Configuration error: {message}</p>;
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="config-error">This widget failed to render.</p>
    ) : (
      this.props.children
    );
  }
}
