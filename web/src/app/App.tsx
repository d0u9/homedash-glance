import { freshness } from "../data/freshness";
import type { SourceDTO } from "../data/protocol";
import type { Store } from "../data/store";
import { useDash, useServerNow } from "../data/useDash";

// App is a temporary status view: it lists every source with its state.
// The dashboard, widgets and views replace it.
export function App({ store }: { store: Store }) {
  const state = useDash(store);
  const serverNow = useServerNow(state.clockOffsetMs);
  const ids = Object.keys(state.sources).sort();
  return (
    <main>
      <h1>homedash-glance</h1>
      <p>
        Stream: <strong>{state.connection}</strong> · revision {state.revision ?? "–"} · build{" "}
        {state.buildId?.slice(0, 12) ?? "–"}
      </p>
      {ids.length === 0 && <p>No sources configured.</p>}
      {ids.map((id) => {
        const src = state.sources[id];
        return src ? <SourceCard key={id} id={id} src={src} serverNow={serverNow} /> : null;
      })}
    </main>
  );
}

function SourceCard({ id, src, serverNow }: { id: string; src: SourceDTO; serverNow: number }) {
  const f = freshness(src, serverNow);
  return (
    <section className={`source ${f}`}>
      <h2>
        {id} <small>{f}</small>
      </h2>
      {src.error && (
        <p className="error">
          {src.error.code}: {src.error.message}
        </p>
      )}
      {src.sample ? (
        <pre>{JSON.stringify(src.sample.data, null, 2)}</pre>
      ) : (
        !src.error && <p>No data yet.</p>
      )}
      {src.sample && <p className="meta">received {src.sample.received_at}</p>}
    </section>
  );
}
