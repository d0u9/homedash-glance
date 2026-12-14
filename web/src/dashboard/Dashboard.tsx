import type { CSSProperties } from "react";
import type { DashboardSpec, PageSpec } from "../config/types";
import type { SourceDTO } from "../data/protocol";
import type { Catalog } from "../i18n/catalog";
import type { WidgetRegistry } from "../widgets/registry";
import { WidgetHost } from "../widgets/WidgetHost";
import { gridArea, placePage } from "./page";
import { usePageFit, usePager } from "./pager";

interface Props {
  registry: WidgetRegistry;
  spec: DashboardSpec;
  sources: Readonly<Record<string, SourceDTO>>;
  contracts: Readonly<Record<string, string>>;
  serverNow: number;
  text: Catalog;
}

type PageProps = Omit<Props, "spec"> & { page: PageSpec };

// Dashboard shows one page per screen and moves a whole page at a time.
// ponytail: every widget re-renders on each store change and each second;
// memoise hosts by their sources when dashboards grow large.
export function Dashboard({ spec, ...rest }: Props) {
  const pages = spec.pages ?? [];
  const index = usePager(pages.length, spec.idle_return);
  const { portrait, scale } = usePageFit();
  if (pages.length === 0) return <p>{rest.text.noWidgets}</p>;
  const style = { "--scale": scale, "--index": index } as CSSProperties;
  return (
    <div className={portrait ? "pages portrait" : "pages"} style={style}>
      <div className="track">
        {pages.map((page, i) => (
          // Pages have no ids; their position in the file is stable per snapshot.
          <Page key={i} page={page} {...rest} />
        ))}
      </div>
    </div>
  );
}

function Page({ page, registry, sources, contracts, serverNow, text }: PageProps) {
  const slots = placePage(page.widgets.map((w) => w.size));
  return (
    <section className="page">
      <div className="page-grid">
        {page.widgets.map((w, i) => {
          const slot = slots[i] ?? null;
          return (
            <WidgetHost
              key={i}
              area={slot && { landscape: gridArea(slot, false), portrait: gridArea(slot, true) }}
              registry={registry}
              spec={w}
              sources={sources}
              contracts={contracts}
              now={serverNow}
              text={text}
            />
          );
        })}
      </div>
    </section>
  );
}
