import type { DashboardSpec } from "../config/types";
import type { SourceDTO } from "../data/protocol";
import type { Catalog } from "../i18n/catalog";
import type { WidgetRegistry } from "../widgets/registry";
import { WidgetHost } from "../widgets/WidgetHost";

interface Props {
  registry: WidgetRegistry;
  spec: DashboardSpec;
  sources: Readonly<Record<string, SourceDTO>>;
  contracts: Readonly<Record<string, string>>;
  serverNow: number;
  text: Catalog;
}

// Dashboard lays widgets out on the configured grid.
// ponytail: every widget re-renders on each store change and each second;
// memoise hosts by their sources when dashboards grow large.
export function Dashboard({ registry, spec, sources, contracts, serverNow, text }: Props) {
  const widgets = spec.widgets ?? [];
  return (
    <div className="grid" style={{ gridTemplateColumns: `repeat(${spec.columns}, 1fr)` }}>
      {widgets.length === 0 && <p>{text.noWidgets}</p>}
      {widgets.map((w, i) => (
        <WidgetHost
          // Widgets have no ids; their position in the file is stable per snapshot.
          key={i}
          registry={registry}
          spec={w}
          sources={sources}
          contracts={contracts}
          now={serverNow}
          text={text}
        />
      ))}
    </div>
  );
}
