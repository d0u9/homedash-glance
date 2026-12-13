import { freshness } from "../data/freshness";
import type { SourceDTO } from "../data/protocol";
import type { Store } from "../data/store";
import { useDash, useServerNow } from "../data/useDash";
import { type Catalog, catalogFor, fill } from "../i18n/catalog";

// App is a temporary status view: it lists every source with its state.
// The dashboard, widgets and views replace it.
export function App({ store }: { store: Store }) {
  const state = useDash(store);
  const serverNow = useServerNow(state.clockOffsetMs);
  const text = catalogFor(state.config.client?.locale);
  const ids = Object.keys(state.sources).sort();
  const stream = fill(text.stream, {
    revision: state.revision ?? "–",
    build: state.buildId?.slice(0, 12) ?? "–",
  });
  return (
    <main lang={text.locale}>
      <h1>{document.title}</h1>
      <p>
        <strong>{text.connection[state.connection]}</strong> {stream}
      </p>
      {ids.length === 0 && <p>{text.noSources}</p>}
      {ids.map((id) => {
        const src = state.sources[id];
        return src ? (
          <SourceCard key={id} id={id} src={src} serverNow={serverNow} text={text} />
        ) : null;
      })}
    </main>
  );
}

interface CardProps {
  id: string;
  src: SourceDTO;
  serverNow: number;
  text: Catalog;
}

function SourceCard({ id, src, serverNow, text }: CardProps) {
  const f = freshness(src, serverNow);
  return (
    <section className={`source ${f}`}>
      <h2>
        {id} <small>{text.freshness[f]}</small>
      </h2>
      {src.error && <p className="error">{`${src.error.code}: ${src.error.message}`}</p>}
      {src.sample ? (
        <pre>{JSON.stringify(src.sample.data, null, 2)}</pre>
      ) : (
        !src.error && <p>{text.noData}</p>
      )}
      {src.sample && <p className="meta">{fill(text.received, { at: src.sample.received_at })}</p>}
    </section>
  );
}
