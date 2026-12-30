import { Component, type ReactNode } from "react";
import { type BindingResult, resolveBinding } from "../binding/resolve";
import type { WidgetSpec } from "../config/types";
import { freshness } from "../data/freshness";
import type { SourceDTO } from "../data/protocol";
import { type Catalog, fill, nameOf } from "../i18n/catalog";
import type { WidgetRegistry } from "./registry";
import type { RenderContext } from "./types";

interface HostProps extends Omit<RenderContext, "size" | "detailOf"> {
  detailOf: (contract: string, source?: string) => string | undefined;
  registry: WidgetRegistry;
  spec: WidgetSpec;
  sources: Readonly<Record<string, SourceDTO>>;
  contracts: Readonly<Record<string, string>>; // source id → the kind it serves
  // area is the card's grid area; null when it does not fit its page.
  area: string | null;
}

// WidgetHost looks up the widget kind, resolves its bindings and renders it
// inside its own error boundary. Configuration errors show in the card, and
// a card with data older than its producer promised is marked as a whole.
export function WidgetHost({ spec, text, area, ...rest }: HostProps) {
  if (!area) return null;
  const stale = Object.values(spec.bindings ?? {}).some((b) => {
    const src = rest.sources[b.source];
    return src !== undefined && freshness(src, rest.now) === "stale";
  });
  return (
    <section
      className="card"
      data-widget={spec.type}
      data-size={spec.size}
      data-stale={stale || undefined}
      style={{ gridArea: area }}
    >
      {spec.title && <h2>{nameOf(spec.title, text)}</h2>}
      <Boundary text={text}>
        <WidgetBody spec={spec} text={text} area={area} {...rest} />
      </Boundary>
    </section>
  );
}

function WidgetBody({
  registry,
  spec,
  sources,
  contracts,
  now,
  text,
  detail,
  detailOf,
}: HostProps): ReactNode {
  const def = registry.get(spec.type);
  if (!def)
    return <ConfigError text={text} message={fill(text.unknownWidget, { type: spec.type })} />;
  if (!def.sizes.includes(spec.size)) {
    const message = fill(text.wrongSize, {
      type: spec.type,
      size: spec.size,
      sizes: def.sizes.join(", "),
    });
    return <ConfigError text={text} message={message} />;
  }
  const inputs: Record<string, BindingResult> = {};
  for (const [name, kind] of Object.entries(def.inputs)) {
    const b = spec.bindings?.[name];
    if (!b) {
      if (def.optional.includes(name)) continue;
      return <ConfigError text={text} message={fill(text.missingBinding, { name })} />;
    }
    const contract = contracts[b.source] ?? "";
    if (kind !== null && contract !== kind) {
      const message = fill(text.wrongKind, { source: b.source, contract, kind });
      return <ConfigError text={text} message={message} />;
    }
    if (kind !== null && (b.path || b.transforms?.length)) {
      return <ConfigError text={text} message={fill(text.wholeKind, { kind })} />;
    }
    inputs[name] = resolveBinding(b, sources[b.source], now);
  }
  const r = def.render(spec.options ?? {}, inputs, {
    now,
    text,
    size: spec.size,
    detail,
    detailOf: (contract, input) =>
      detailOf(contract, input === undefined ? undefined : spec.bindings?.[input]?.source),
  });
  return r.ok ? r.value : <ConfigError text={text} message={r.error} />;
}

function ConfigError({ text, message }: { text: Catalog; message: string }) {
  return <p className="config-error">{fill(text.configError, { message })}</p>;
}

class Boundary extends Component<{ children: ReactNode; text: Catalog }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="config-error">{this.props.text.widgetFailed}</p>
    ) : (
      this.props.children
    );
  }
}
