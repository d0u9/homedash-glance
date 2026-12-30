import { type CSSProperties, type ReactNode, useRef } from "react";
import { type Reading, useReading } from "../app/scroll";
import type { DashboardSpec, PageSpec } from "../config/types";
import type { DetailState } from "../data/details";
import type { SourceDTO } from "../data/protocol";
import type { Catalog } from "../i18n/catalog";
import type { WidgetRegistry } from "../widgets/registry";
import { ListReset } from "../widgets/ScrollList";
import { WidgetHost } from "../widgets/WidgetHost";
import { gridArea, phoneArea, phoneOrder, placePage } from "./page";
import { usePageFit, usePager } from "./pager";

interface Props {
  registry: WidgetRegistry;
  spec: DashboardSpec;
  sources: Readonly<Record<string, SourceDTO>>;
  contracts: Readonly<Record<string, string>>;
  serverNow: number;
  text: Catalog;
  detail: (name: string, key: string) => DetailState;
  detailOf: (contract: string, source?: string) => string | undefined;
}

// Place is where the reader is, kept when the layout changes between phone
// and desktop: the page on a desktop, the card being read on a phone.
interface Place {
  page: { current: number };
  reading: { current: Reading | null };
}

// Screens is what both layouts take: the pages and the language switch, which
// stands in the corner on a desktop and below the last page on a phone.
type Screens = Props & { language: ReactNode };

type PageProps = Omit<Props, "spec"> & { page: PageSpec; phone?: boolean };

// Dashboard is the configured pages, laid out for the screen it is on.
export function Dashboard({ phone, ...props }: Screens & { phone: boolean }) {
  const place = useRef<Place>({ page: { current: 0 }, reading: { current: null } }).current;
  if (!props.spec.pages?.length) return <p>{props.text.noWidgets}</p>;
  return phone ? (
    <PhonePages {...props} place={place.reading} />
  ) : (
    <PagedPages {...props} place={place.page} />
  );
}

// PhonePages shows every page in one column the browser scrolls. It never
// returns to the start by itself: that would interrupt reading.
function PhonePages({ spec, place, language, ...rest }: Screens & { place: Place["reading"] }) {
  const el = useRef<HTMLDivElement>(null);
  const onScroll = useReading(el, place, ".page-grid > *");
  return (
    <div ref={el} className="phone-pages" onScroll={onScroll}>
      {spec.pages?.map((page, i) => (
        <Page key={i} page={page} phone {...rest} />
      ))}
      {language}
    </div>
  );
}

// PagedPages shows one page per screen and moves a whole page at a time.
// ponytail: every widget re-renders on each store change and each second;
// memoise hosts by their sources when dashboards grow large.
function PagedPages({ spec, place, language, ...rest }: Screens & { place: { current: number } }) {
  const pages = spec.pages ?? [];
  const [index, rests] = usePager(pages.length, spec.idle_return, place);
  const scale = usePageFit();
  const style = { "--scale": scale, "--index": index } as CSSProperties;
  return (
    <ListReset.Provider value={rests}>
      <div className="pages" style={style}>
        {language}
        <div className="track">
          {pages.map((page, i) => (
            // Pages have no ids; their position in the file is stable per snapshot.
            <Page key={i} page={page} {...rest} />
          ))}
        </div>
      </div>
    </ListReset.Provider>
  );
}

function Page({
  page,
  phone,
  registry,
  sources,
  contracts,
  serverNow,
  text,
  detail,
  detailOf,
}: PageProps) {
  const widgets = phone ? phoneOrder(page.widgets) : page.widgets;
  const sizes = widgets.map((w) => w.size);
  const areas = phone ? sizes.map(phoneArea) : placePage(sizes).map((s) => s && gridArea(s));
  return (
    <section className="page">
      <div className="page-grid">
        {widgets.map((w, i) => (
          <WidgetHost
            key={i}
            area={areas[i] ?? null}
            registry={registry}
            spec={w}
            sources={sources}
            contracts={contracts}
            now={serverNow}
            text={text}
            detail={detail}
            detailOf={detailOf}
          />
        ))}
      </div>
    </section>
  );
}
