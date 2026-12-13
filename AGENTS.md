# AGENTS.md

homedash-glance is a glanceable live home dashboard for any screen. A single
Go binary subscribes to n8n, keeps summary data in memory and pushes it to
browsers over SSE. Read the [architecture](docs/architecture.md) before
changing behaviour. It describes the target design, not finished
functionality.

The global rules apply here. This file adds only what is specific to this
repository.

## Data in the repository — mandatory

The repository holds code only. Deployment facts (hosts, n8n URLs, topics,
instruments, secrets) belong to the configuration repository.

- Secrets reach the program only through `*_env` settings. No file in the
  repository holds a secret, a token or a real address.
- Use invented data in tests, examples and docs: sources `example_weather`,
  `example_quotes`; instruments `AAA`, `BBB`; hosts `dash.example.test`,
  `n8n.example.test`.
- Never copy real topic payloads, instruments, hostnames or IPs from a
  running n8n or Home Assistant.

## Data model — mandatory

- **n8n is the only data source.** HomeDash never talks to Home Assistant
  and holds no HA credentials. MQTT is reserved for future device control;
  no data is read from MQTT.
- **HomeDash writes nothing upstream.** It subscribes and reads. The only
  outbound writes are WebSub subscribe requests.
- **Subscriber first.** Nothing is fetched or subscribed until a browser is
  connected. `active = clients > 0`, with no grace period. Leases are
  renewed only while active and expire naturally; HomeDash never
  unsubscribes.
- **One path into the cache.** Every sample, pulled or pushed, goes through
  `Sink.Accept`: size limit, JSON check, `observed_at`, `fields`, version or
  generation check, commit. Nothing else writes the cache.
- **One accept rule.** With versions, the larger version wins; without,
  request ID plus data generation. One function owns it.
- **Derived over stored.** Freshness, expiry and `active` are computed
  from stored facts, never stored. `ExpiresAt` is computed once, at accept,
  from `observed_at` (else received time) plus TTL.
- **The cache holds only adapted data.** `fields` is the only public
  filter; raw payloads never leave the accept path.
- **Full replacement.** A sample replaces the source's data; there are no
  partial merges.
- **Summary and detail are separate paths.** Summary data is cached and
  pushed over SSE. Detail data is fetched on request into a byte-bounded
  LRU and never pushed.
- **Display computation is frontend pure functions.** Indicators (EMA,
  MACD, Elder Impulse) and weekly bars are computed in the browser from
  daily bars. The backend never computes them.
- **Configuration is YAML `version: 1`.** Formats change in place, with no
  aliases or compatibility shims. A breaking change bumps the version.

## Code structure — mandatory

- **Backend layers.** `cmd/homedash-glance` calls `internal/app`, the only
  composition root. `internal/data` is the core: it imports only the
  standard library and `internal/jsonptr`, never HTTP, SSE, YAML or a
  provider.
  `internal/provider/*` and `internal/transport/*` import `internal/data`,
  never each other. `internal/config` parses and validates; it never does
  network I/O or holds runtime state.
- **One lock for summary state.** `internal/data` guards summary state with
  one lock. No network I/O, JSON parsing or blocking send happens while it
  is held.
- **Adapters do not reconnect.** A Watcher reports failure only by
  returning from `Run`; the core owns backoff and restarts.
- **State belongs to a value.** Runtime state lives in `Service` and the
  values it builds. Package-level values are constants or registries only.
- **Kinds go behind a registry.** Widgets, Views and Chart Renderers each
  have one interface and one registry. Generic code iterates the registry
  and never switches on a kind. A Fetcher has one implementation and no
  registry until a second exists.
- **Frontend is React + TypeScript**, built with Vite. Client state lives
  in one `Store` (`web/src/data/store.ts`); components read it through
  `useDash`. Only `web/src/data/client.ts` opens an `EventSource`.
- **Frontend layers.** `web/src/data/` owns the protocol, connection and
  store; `binding/` turns source fields into widget input; `widgets/`,
  `views/` and `chart/` render. Widgets, views and renderers never fetch,
  subscribe or read the store directly; their host passes input in.
- **Widgets declare inputs and parse options.** A widget kind is one file
  with `defineWidget` (its binding names, a hand-written `parseOptions` and
  its component) plus one entry in `web/src/widgets/registry.ts`. Values
  reach widgets only through `resolveBinding`; widgets never test raw
  source data.
- **Hosts fetch, widgets render.** A widget that throws or gets invalid
  input shows an error in its own place and leaves the page working.
- **Chart libraries stay behind renderers.** Only files under
  `web/src/chart/renderers/<lib>/` import a chart library, and they are
  loaded with dynamic `import()`.
- **Shared test vectors.** Behaviour that both Go and TypeScript implement
  (JSON Pointer, freshness, protocol, weekly bars) is tested from the same
  files in `testdata/`.

## Ownership

Look here before writing a helper, a loop or a type. A second caller of
something without a row adds the row and its owner in the same change.

| To do                         | Use                                         | Do not write                              |
| ----------------------------- | ------------------------------------------- | ----------------------------------------- |
| Write summary state           | `Sink.Accept`                               | direct cache writes from a provider       |
| Decide whether a sample wins  | the accept rule in `internal/data`          | version or generation checks elsewhere    |
| Compute expiry and freshness  | `internal/data` constructors and methods    | a stored freshness flag                   |
| Project payload fields        | the `fields` adapter in `internal/data`     | per-source field picking                  |
| Outbound HTTP                 | the shared `http.Client` per Connection     | a new client or `http.DefaultClient`      |
| Compare secrets and signatures | `crypto/subtle`, `crypto/hmac`             | `==` on secrets                           |
| Logging                       | `log/slog`                                  | `log` or `fmt` to stderr                  |
| Tests that use time           | `testing/synctest`                          | `time.Sleep` in tests                     |

## Changing code

- **Look before writing — mandatory.** Check the Go standard library first:
  `slices`, `maps`, `cmp`, `strings`, `bytes.Clone`, `encoding/json`,
  `net/http.ResponseController`, `container/list`, `log/slog`. In
  TypeScript: `Array.prototype` methods, `structuredClone`, `URL`, `Intl`.
- A new dependency is the user's decision, presented with its maintenance
  state and what breaks without it.
- A function stays within 60 lines, unless it is one flat table.
- Run `make check` before every commit: `go vet`, `gofmt`, `go test -race`
  and, in `web/`, `npm run check` (Biome, Vitest, type check, build).
  `npm run format` applies Biome's fixes.

## Guards

Guarded now:

- Function length: `TestFunctionLength` in `internal/guard`, limit 60
  lines. Never raise the limit.
- Frontend function length: Biome rule `noExcessiveLinesPerFunction` with
  `maxLines: 60` in `web/biome.json`.
- Widget types are unique: `registry.test.ts` in `web/src/widgets`.
- Core imports: `TestCoreImports` in `internal/guard`.
- Providers and transports never import each other: `TestAdapterImports`
  in `internal/guard`.

Each rule below gets its test with the first code it applies to; until then
it is kept by review.

| Rule                                         | Planned guard          | Why none yet  |
| -------------------------------------------- | ---------------------- | ------------- |
| Only `Sink.Accept` writes the cache          | source scan test       | no code yet   |
| No `http.DefaultClient`, no real `time.Sleep` in tests | source scan test | not written yet |
| Only chart renderers import a chart library  | import boundary test   | no frontend yet |
| Ownership table matches the code             | table check            | no code yet   |

Rules no test can see, kept by review:

- No network I/O while the lock is held: a call graph property, not a
  source pattern.
- No deployment data in the repository: invented data is not detectable by
  pattern.

## Known violations

A change that cannot keep a rule adds its line here.

None at present.
