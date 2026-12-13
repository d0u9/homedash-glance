import type { DashboardSpec } from "../config/types";
import type { SourceDTO } from "../data/protocol";
import { WidgetHost } from "../widgets/WidgetHost";

interface Props {
  spec: DashboardSpec;
  sources: Readonly<Record<string, SourceDTO>>;
  serverNow: number;
}

// Dashboard lays widgets out on the configured grid.
// ponytail: every widget re-renders on each store change and each second;
// memoise hosts by their sources when dashboards grow large.
export function Dashboard({ spec, sources, serverNow }: Props) {
  const widgets = spec.widgets ?? [];
  return (
    <div className="grid" style={{ gridTemplateColumns: `repeat(${spec.columns}, 1fr)` }}>
      {widgets.length === 0 && <p>No widgets configured.</p>}
      {widgets.map((w, i) => (
        // Widgets have no ids; their position in the file is stable per snapshot.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <WidgetHost key={i} spec={w} sources={sources} serverNow={serverNow} />
      ))}
    </div>
  );
}
