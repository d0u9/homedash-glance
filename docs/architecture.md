# HomeDash — Software Architecture Design

| Item | Description |
| --- | --- |
| Version | v0.5 |
| Status | Draft — Freeze as tests once the contracts are confirmed |
| Date | 2026-12-13 |
| Scope | Software layering, core contracts, data management, synchronization, visualization, and implementation constraints |
| Supersedes | v0.4 |

> This document incorporates the reviews and discussions following v0.4. Major changes: data is read only from producers through kind contracts; producers and HomeDash communicate through WebSub subscriptions (signed using the Standard Webhooks approach), replacing the Ingest push endpoint; data follows two separate paths, summary (cached and pushed in real time) and detail (requested on demand); `fields` replaces `expose`; a page model and chart abstraction are introduced. The interfaces are draft designs in Go / TypeScript style and have not been implemented, compiled, or tested. Mermaid diagrams can be rendered in editors such as Obsidian.

## 1. Project Positioning and Scope

HomeDash is a lightweight, self-hosted home information aggregation and visualization system. It is responsible for data subscription and acquisition, in-memory caching, field adaptation, real-time delivery to browsers, and visualization. It is not responsible for long-term data storage.

Producers collect, store, and organize data; HomeDash reads them through contracts (Sections 5 and 6.6). A producer may be a workflow engine, a home automation system, or a vendor API; which ones a deployment uses is its configuration, and the product names none. A producer may serve other readers, so HomeDash adapts to it and never asks it for interfaces of HomeDash's own.

Initial content: summaries and details for stocks, futures, and exchange rates (including Elder Impulse), weather, household temperature and humidity sensors, and switch states.

### 1.1 Core Behavior

- The cache is empty at startup; no data is acquired.
- Registration of any consumer triggers cache preparation and push delivery: when the first browser connects, HomeDash subscribes to or starts pulling each configured Source and retrieves the initial data. Subsequent data changes are pushed by producers (or pulled at the Source's interval), and HomeDash pushes them to all browsers.
- Browsers do not poll domain data. Summary data is pushed by the server; detail data is requested on demand when a detail page is opened.
- Multiple browsers share a single cache; the number of browsers does not increase upstream requests.
- Subscriptions are no longer renewed after the last browser disconnects. Existing subscriptions continue to receive deliveries until expiration, and the cache is retained.
- No database is introduced; data is reacquired after a restart.

### 1.2 Non-goals

The first release will not implement distributed deployment, persistence, reliable message queues, event replay, arbitrary scripting, layout editing, configuration hot reloading, multiple Dashboards, or device control.

### 1.3 External Interaction Boundaries

- Data is read only through configured Sources: HTTP pull, WebSub subscription, or a file. HomeDash writes nothing upstream except WebSub subscribe requests.
- Future device control will use an independent Action channel with its own contract and must never reuse the read-only state channel.

### 1.4 Deployment Model

A single Go process and binary, with the frontend compiled into embedded static assets. Use the latest stable Go version available at the start of the project. Target modern desktop and phone browsers. Docker is outside the scope of this document.

### 1.5 Naming

This project uses `homedash-glance` in logs, account names, and documentation, to tell it apart from other “Home Dash” names a deployment may already use. “First release” refers to the initial published release; `/api/v1` refers to the protocol version; configuration `version: 1` refers to the configuration format version. These three versions are independent.

## 2. Design Principles

| Principle | Specific Constraints |
| --- | --- |
| Lightweight | Introduce only modules and dependencies that provide tangible benefits |
| High Cohesion | Keep code with the same reasons for change and consistency constraints within the same boundary |
| Low Coupling | Interact across modules through minimal contracts; do not share mutable data |
| Dependency Inversion | The core defines integration contracts; adapters implement them |
| Subscriber-initiated | Consumers must subscribe before receiving pushes; producers do not know their consumers in advance |
| On-demand | Subscribe and acquire data only when someone is viewing it |
| Data-source Agnostic | The core standardizes metadata without understanding domain fields or indicators |
| Configuration-driven | Data integration and Dashboard definitions are declarative |
| Composition over Inheritance | Pull / Watch are composable capabilities |
| Derived over Stored | Do not store state that can be derived from existing facts |
| Strategy + Registry | When multiple implementations share a behavior, use one abstraction and one registry (Widget, View) |
| Fault Isolation | Isolate failures of individual data sources, components, and slow clients |

Ownership of computation: data collection, storage, and organization belong to producers; deterministic presentation computations (technical indicators, weekly bar aggregation, unit conversion) are implemented as pure functions in the frontend. Rules that judge data (marking it, sending notifications) belong to the producer, because they must run when no browser is open; HomeDash only draws their results (Section 13.4).

## 3. Architecture Overview

### 3.1 Backend Source Code Dependencies

```mermaid
flowchart TB
    Main[cmd/homedash-glance] --> App[app / Composition Root]
    App --> Config[config]
    App --> Provider[provider/http, provider/websub]
    App --> Transport[transport/httpapi]
    App --> Core[data / Application Core]
    Provider --> Core
    Transport --> Core
    Core --> Std[Go standard library]
```

Arrows indicate the direction of source code dependencies. The core does not import HTTP, SSE, YAML, or any concrete Provider.

### 3.2 Runtime Data Flow

```mermaid
flowchart TB
    subgraph P[Producer]
        T[Stored data]
        TOP[topic GET]
        HUB[WebSub hub]
        DET[detail GET]
        T --> TOP
        T --> HUB
        T --> DET
    end
    subgraph B[HomeDash Backend - one process]
        WS[WebSub adapter] -->|subscribe / renew| HUB
        HUB -->|signed delivery| CB[Callback handler]
        CB --> WS
        WS -->|initial / resync GET| TOP
        WS --> A[validate contract]
        A --> O
        subgraph O[Observable State Store - one lock]
            M[State / revision]
            Q[Subscribers / dirty sets]
            M --> Q
        end
        Q -. clients count .-> WS
        Q --> SSE[SSE Handler]
        DH[Detail handler / LRU] -->|on demand| DET
    end
    SSE -->|snapshot / update / heartbeat| C[Data Client]
    UI[Detail views] -->|GET details| DH
    subgraph W[HomeDash Frontend]
        C --> CS[Client Store]
        CS --> BH[Binding]
        BH --> WH[Widget Host]
        WH --> WC[Widgets]
        R[Router] --> D[Dashboard]
        R --> UI
        D --> WH
        UI --> CH[Chart component]
        WC --> CH
    end
```

### 3.3 Two Data Paths

| Path | Content | Acquisition | Browser Delivery | Cache |
| --- | --- | --- | --- | --- |
| Summary | Prices, price changes, weather, current sensor readings, etc. | WebSub subscription + initial / fallback GET | Real-time SSE push | Summary cache (Source) |
| Detail | Large datasets such as daily price history | On-demand GET when a detail page is opened | HTTP request / response | Detail LRU + browser HTTP cache |

Detail data does not enter a Source and is not broadcast via SSE. An open page asks for a detail again after `details.*.refresh` (default 1 hour). If real-time details are required in the future, the model can be extended with parameterized Sources and per-Source reference counting without affecting the existing model.

### 3.4 Core Abstractions

| Concept | Nature | Responsibility |
| --- | --- | --- |
| Connection | Configuration | External system address and credentials |
| Fetcher | Runtime capability | Perform a single pull and return a Sample |
| Watcher | Runtime capability | Maintain a subscription and continuously submit Samples (the WebSub adapter is the first implementation) |
| Source | Lifecycle unit | Summary data, capability composition, refresh policy, field adaptation |
| Detail | Configuration | Detail resource acquired on demand by key |
| RefreshPolicy | Value object | Interval, Timeout |
| Sample | Input data | Payload, external version, observation time |
| CachedSample | Accepted data (immutable) | Sample together with receipt and expiration times |
| SourceState | Public state | Current data and error |
| Binding | Configuration | Mapping from Source fields to Widget inputs |
| Widget / View / Chart Renderer | Static frontend registration | Visualization unit, detail view, chart library adapter |

## 4. Protocol Contract (HomeDash ↔ Browser)

This protocol is used only by the frontend bundled in the same binary and may evolve between releases. Golden JSON files ensure consistency between Go and TypeScript.

### 4.1 Endpoint

| Method | Endpoint | Responsibility |
| --- | --- | --- |
| GET | `/` | Web application (hash-based routing) |
| GET | `/api/v1/events` | SSE state subscription; the first message carries public configuration |
| GET | `/api/v1/details/{kind}/{key}` | Detail resource, requested on demand |
| GET / POST | `/api/v1/websub/{source}` | WebSub callback (see Section 5), for the producer's hub only |
| GET | `/api/v1/status` | Runtime status and diagnostics: contract, version, `data_version`, expiration status, errors, and consecutive failure count for each data source; reads do not count as subscribers or activate data sources; fields are unstable and will not be frozen |
| GET | `/health` | Health check; returns 503 during shutdown; does not count toward demand |

- Unmatched paths under `/api/` return a 404 JSON response rather than falling back to the frontend page.
- Validate the `Host` header of every request; return 403 if it is not in `server.allowed_hosts` (protection against DNS rebinding).
- Routing uses the standard library's `net/http.ServeMux`.

### 4.2 SSE Events

```text
event: snapshot
data: {"revision":100,"server_time":"…","build_id":"…","heartbeat":15,"config":{…},"sources":{"markets":{…},"weather":{…}}}

event: update
data: {"revision":105,"server_time":"…","sources":{"markets":{…}}}

event: heartbeat
data: {"server_time":"…"}

```

- `snapshot`: the first message on every new connection; replaces the entire client state and configuration and starts a new synchronization epoch.
- `update`: uses the same `sources` structure as snapshot, merged by Source; one update may contain multiple Sources; empty batches are not sent.
- `heartbeat`: a named event (EventSource does not expose SSE comments to JavaScript); its interval is supplied in the snapshot's `heartbeat` field (seconds); it carries `server_time` for clock correction and does not advance the revision.
- Public configuration contains only `client`, the kind of each Source, and `dashboard`; connections, addresses, paths, and credentials are not sent to clients.
- Do not send the SSE `id:` field or rely on Last-Event-ID.

### 4.3 Source State

```json
{
  "sample": {
    "data": {"…": "…"},
    "observed_at": "2026-12-12T11:59:48Z",
    "received_at": "2026-12-12T11:59:50Z",
    "expires_at": "2026-12-12T12:59:48Z"
  },
  "error": null
}
```

- `sample: null` indicates absence of data; `sample.data: null` indicates that the data itself is JSON null.
- `observed_at` may be absent; `expires_at` is absent when the data never expires.
- `error` is either `null` or `{"code","message","at"}`. The fixed error code set is: `timeout`, `unreachable`, `http_status`, `invalid_json`, `too_large`, `rejected` (valid JSON that violates Source rules), `contract_mismatch` (kind or version mismatch), `mapping_failed` (jq mapping error, timeout, or output count other than exactly one), and `subscribe_failed` (subscription request failure or verification timeout). `message` is a sanitized, limited description containing no credentials, query parameters, or request body.
- The protocol does not contain `fetching`. UI: display “No data available” when `sample` is null and there is no error.
- Clients ignore unknown fields and event types; unknown error codes are displayed as generic errors.

### 4.4 Revision and Time

- `revision` is a JSON number, starts at 0 when the process starts, and increments only when a visible state change is committed.
- Each snapshot starts a new synchronization epoch; update revisions within the epoch must be strictly increasing, otherwise the client closes the connection and reconnects.
- Timestamps use RFC 3339 UTC.

### 4.5 Detail API

- `GET /api/v1/details/{kind}/{key}`: `kind` is a Detail declared in the configuration (e.g., `bars`); `key` is the item's `id` (e.g., `aaa`, `bbb`) and allows only `[a-z0-9_-]`.
- Responses carry an `ETag` (data version); the browser revalidates using `If-None-Match`, receiving 304 if unchanged.
- The HomeDash detail cache is keyed by (kind, key, version), with the version supplied by summary data. Concurrent requests for the same key are coalesced into a single upstream request. Specific invalidation rules will be determined during implementation.

### 4.6 Compatibility

The frontend and backend are released in the same binary. If the snapshot's `build_id` differs from the one at page load, reload the page, at most once per `build_id`. `index.html` uses `no-cache`; hashed static assets use `immutable`.

## 5. Producer Contract (HomeDash ↔ Producers)

### 5.1 WebSub

Subscriptions, verification, and delivery are governed by the [WebSub v1 contract](../contracts/websub/contract.yaml) and [interaction rules](../contracts/websub/rules.yaml).
The [field definitions](../contracts/websub/schema.json) describe subscription forms, verification queries, and delivery headers, respectively.
Both parties use [shared test vectors](../contracts/websub/vectors.json) to verify signatures and timestamp tolerance.
The hub and topic URLs are supplied by deployment configuration.

The verification GET must match the current subscription attempt. After storing a change, the hub sends the current envelope to the corresponding subscription to cover updates occurring between the initial read and the table write.

### 5.2 Data Structure Conventions

- Requests to a Connection may carry a Bearer token (`bearer_token_env`). A detail path takes the key, e.g. `path: /bars?instrument={key}`.
- A topic GET and a push delivery carry the same envelope.

- Data structures are defined exclusively by the contracts in `contracts/` (AGENTS.md, “External interfaces”). Each data type is a kind: collection metadata plus an `items` array, whose order is the display order.
- Items requiring details have a separate contract for their detail API.
- Detail keys use the item's `id`, not vendor symbols (`^GSPC` and `CL=F` are unsuitable for URL paths).

## 6. Core Contracts

### 6.1 Source Model

- Source = ID + declared kind (`contract`) + capability composition + refresh policy.
- Capabilities are expressed through configuration blocks, not a `mode` field:

| Configuration Block | Capability | Description |
| --- | --- | --- |
| `websub` | Watcher (WebSub adapter) | Subscribe, renew, receive deliveries; includes initial and fallback GET, so no separate `pull` is needed |
| `pull` | Fetcher | Periodic polling for interfaces without a subscription mechanism |

- A Source must have at least one capability; otherwise configuration validation fails.
- Data submitted through push and subscription mechanisms is always a full replacement; partial updates are not merged.
- Expiration: expiration time = `observed_at` + `max_silence_seconds`. Both are supplied in the envelope and represent the producer's commitment. If `observed_at` is null, use the receipt time as the basis; if `max_silence_seconds` is null, the data never expires. There is no TTL in the configuration. Reject samples if the promised duration exceeds Go's time.Duration range or the expiration time cannot be represented in RFC 3339.
- `contract` is required (see Section 6.6).
- Source IDs allow only `[a-z0-9_-]`.

### 6.2 Acceptance Rules

- A sample with a greater `data_version` replaces the current sample. An equal-version sample confirms the current sample (clearing errors and failure counts), preserves the original data and version, and refreshes freshness metadata using the new envelope and receipt time. Discard equal-version confirmations received earlier but validated later; silently discard lower versions. GET results and push deliveries may arrive out of order.
- Pull requests for the same Source use requestID to ensure local race safety (if an update arrives during a pull, discard the obsolete pull result).
- Every sample follows the same processing path (`Sink.Accept`): size limit, JSON validation, jq mapping (only for Sources and Details with `mapping` configured), envelope contract validation, kind and version checks, data contract validation, acceptance rules, and commit. A kind or version mismatch fails only the affected Source, with error code `contract_mismatch` and a message identifying both versions and an actionable remedy.

### 6.3 Consistency Invariants

Each invariant must have at least one corresponding test:

1. Atomic subscription: if the snapshot has revision R, every subsequent update has a revision greater than R, with no changes missed.
2. After each update, the client state exactly matches the server state at that revision.
3. Each Source has at most one pull request in flight at any time.
4. When external versions exist, accept only newer versions; without versions, discard both results and errors of pulls that complete after the data generation changes, without altering the schedule.
5. Acquisition failures do not delete existing data.
6. No network I/O, JSON parsing, or blocking sends occur while holding the lock.
7. When no browsers are connected, initiate no new pulls and renew no subscriptions; existing subscriptions continue receiving deliveries until expiration.
8. The cache contains only kind data that has passed contract validation.
9. Revisions increment only when visible state changes; heartbeats do not advance revisions.
10. After shutdown, reject push deliveries and new subscriptions, and ensure all goroutines exit.

### 6.4 Watcher Contract

```go
// Sink: the sole entry point through which acquisition adapters write state.
// One Sink per Source, valid across Run invocations: deliveries arriving before subscription expiration are accepted even between runs.
type Sink interface {
    Accept(Sample) error // Full replacement; the core executes the processing path in Section 6.2.
}

type Watcher interface {
    Run(ctx context.Context, sink Sink) error
}
```

- The core calls `Run` when browsers are connected; when none are connected, it cancels ctx (for the WebSub adapter, this means stopping renewals).
- `Run` must return upon ctx cancellation. If it returns an error, the core restarts it with backoff; returning nil while ctx is not canceled is also treated as an error.
- Reconnection and backoff are exclusively the core's responsibility; adapters do not reconnect independently. Failures are reported only through errors returned by `Run`.
- Whenever a subscription is established or reestablished, the adapter must first submit a complete dataset.
- `Accept` may be called concurrently by push deliveries and fallback GET requests; the core compares versions under the lock and silently discards older versions.
- Each data submission by a Watcher affects scheduling in the same way as a push: if `pull` is configured, reschedule the next pull.
- One Watcher per Source. When underlying connections need to be shared, reuse them by Connection within the provider without changing the core contract.
- WebSub callback requests first reach the transport layer (Host validation and size limits), then are delegated to the appropriate adapter, which verifies the signature and version before calling `Accept`.
- Future subscription mechanisms (if needed) implement the same contract.

### 6.5 Configuration Structure

```yaml
version: 1

server:
  listen: 0.0.0.0:8080          # Required; no default
  allowed_hosts: [dash.example.test]   # Required; includes the hostname producers use to reach HomeDash
  callback_base: http://dash.example.test:8080       # Address producers use to reach HomeDash for WebSub callbacks
  heartbeat: 15s
  max_clients: 50                     # Event streams open at once; further ones get 503
  memory_limit_mib: 300               # Soft limit of the Go runtime; must exceed the sum of details.*.cache_mib

client:                               # Sent with the snapshot
  hidden_disconnect: 5m
  locale: en-US                       # Selects the frontend translation catalog; defaults to English
  up_color: green                     # Colour of a rise: green (default) or red, whatever the language

log:                                  # Written to standard error
  level: info                         # debug, info (default), warn or error
  format: text                        # text (default) or json

connections:
  producer:
    base_url: http://producer.example.test:5678
    bearer_token_env: PRODUCER_TOKEN

sources:
  markets:
    contract: homedash.quote
    websub:
      connection: producer
      hub: /hub
      topic: /quotes
      lease: 10m
      resync: 1h
  weather:
    contract: homedash.weather
    websub: {connection: producer, hub: /hub, topic: /weather}
  calendar:
    contract: homedash.calendar
    pull: {connection: producer, path: /calendar, interval: 6h}
  outdoor:
    contract: homedash.weather
    mapping: open-meteo.jq            # File under mappings_dir
    pull: {connection: open_meteo, path: "/v1/forecast?...", interval: 15m}

  floorplan:
    contract: homedash.layout
    file: {name: layout.json, interval: 30s}   # File under assets_dir

plugins_dir: plugins                  # Trusted local ES modules, loaded on restart
mappings_dir: mappings                # Relative paths are resolved against the configuration file
assets_dir: assets                    # Read-only; served to browsers under /files/

details:
  bars:
    connection: producer
    mapping: bars.jq                  # Optional, as for a source
    path: /bars?instrument={key}

dashboard:
  title: Home
  idle_return: 1m                     # Inactivity before returning to the first screen; 0 disables return
  pages:                              # One screen per page
    - widgets:
        - type: markets
          title: Markets
          size: medium                # small | medium | large | xlarge
          bindings:
            data: {source: markets}
```

- The configuration file uses YAML; its path is specified by the `-config` command-line argument or an environment variable. `homedash-glance check -config FILE` performs the same checks as startup (configuration, `*_env`, contracts), without network access or listening on a socket, and exits with code 0 on success. The format is changed directly, without backward compatibility. Any upgrade and any backward compatibility work require separate explicit user approval in advance.
- Credentials are read from environment variables exclusively through `*_env` fields; startup fails if a variable is missing. Do not perform `${VAR}` expansion across the entire file.
- `pull` defaults: `method: GET`, `timeout: 10s`; minimum `interval` is 1s. `path` may include query parameters and is resolved against `base_url` using `url.Parse` and `ResolveReference`.
- A `file` data source reads a file under `assets_dir` (e.g., a layout exported by an editor). The file contains kind data, which the Provider wraps in an envelope: `data_version` is the file modification time (nanoseconds); if content changes without an increase in modification time (e.g., restoring an older file with `rsync -a`), use the previous version plus one to guarantee monotonic increase. `observed_at` and `max_silence_seconds` are null. Reread at the specified `interval` (default 30s), following the same `Sink.Accept` path. `name` must be a filename only. Read regular files only (FIFOs and devices can block reads); each read has a 5-second time limit. Startup and `check` fail if `assets_dir` or `mappings_dir` is not a directory.
- `assets_dir` is served read-only to browsers through `GET /files/<file>` (for floor plan images), without directory listing; the application never writes to it. The primary reading is always the first ref; retain an empty slot if it is missing.
- No `provider:` field: HTTP, WebSub, and file are currently distinguished by configuration blocks. If a second Provider needs the same block, add a `provider` field to the connection.
- There is only one Dashboard, consisting of multiple pages, each occupying exactly one screen. Sizes are modeled on Apple widgets: each page has an 8×4 grid, laid out for a MacBook Pro browser window (1520×776), then uniformly scaled to fill the screen, following the StandBy approach; one cell is approximately the size of a small Apple widget on Mac. `small` 1×1, `medium` 2×1, `large` 2×2, `xlarge` 4×2. Other screens define their own pagination under `dashboard.routes.<name>` and are accessed via `/<name>`, sharing data sources and `idle_return`. Routing provides a legacy browser page (`legacy/index.html`): transpilation, polyfills, and CSS fallbacks target Chromium M63 (2019 Samsung Tizen 5.0 TVs), generated by `@vitejs/plugin-legacy` using the main page's stylesheet. The legacy page does not load plugins (which require import maps). CSP allows the hash of every inline script in both pages. Sizes and page shapes are defined in `$defs/WidgetSize` (`x-shapes`, `x-page`) of the shared schema, read by both backend `contracts.WidgetSizes` and the frontend. Recursively halve each page along its longer side (halving the height when square) until individual cells remain; each widget size corresponds to a block at one level. Widgets are placed in order into the first empty block of the corresponding size. If the total number of occupied cells does not exceed 32, all widgets are guaranteed to fit (proved by a frontend test exhaustively enumerating all reachable states). `testdata/page-fit/vectors.json` is executed by both Go and TypeScript. Page transitions use animated full-screen scrolling and never stop between screens; the first screen follows the last; `idle_return` returns to the first screen after inactivity.
- A phone, a screen at most 480 px wide or a touch screen narrower than 600 px or at most 480 px high, shows the same pages: two columns of cells, all pages one after another, scrolled by the browser. A widget keeps its cells; one wider than two columns (`xlarge`) moves its right half below its left, except that the calendar puts the weather above the month. A widget's optional `phone_order` places it among its page's widgets on a phone, lowest first; those without one follow in file order, and the desktop ignores it. Nothing is scaled, and `idle_return` does not apply, since it would interrupt reading. From 700 px, held sideways, it has four columns of cells. Turning it keeps the card being read in place.
- Each reference relationship is declared in one place and validated centrally: `websub.connection`, `pull.connection`, and `details.*.connection` reference a Connection; `bindings.source` references a Source.
- Validation covers unknown fields, duplicate IDs, references, time ranges, JSON Pointer syntax, and layout. `contract` must identify a kind implemented by the application (checked against embedded contracts at startup). Warn about Sources not referenced by any Widget.
- The backend does not validate Widget types, options, or View names (their registries reside in the frontend). The frontend displays configuration errors in the corresponding locations.
- Configuration pipeline: raw configuration → parsing and validation → resolution of references, environment variables, and defaults → construction of runtime objects. Raw configuration is read-only; defaults are applied to the derived model.

### 6.6 Contracts and Kinds

- Only contracts whose root schema is marked `x-source-kind: true` may be used as data sources. Both the backend registry and the frontend type generator read this marker. Each Source declares the kind it provides (`contract: homedash.weather`). No mapping is needed when the producer emits the envelope for that kind natively; this is the default approach.
- Other formats are converted to the kind by the Source's jq mapping or by an external adapter. There are no backend plugins.
- jq mapping: `sources.*.mapping` and `details.*.mapping` are a filename under `mappings_dir` (`[a-z0-9_-]+.jq`) or a recipe `<id>/<name>.jq` from a loaded plugin; see [Plugin Documentation](plugins.md). The application takes the producer's raw JSON as input and outputs a complete envelope (including `data_version`, `observed_at`, and `max_silence_seconds`), then validates it in the same way as a native sample. Mappings are deployment data, stored outside the repository and read-only to the application. They are compiled at startup and during `check`; syntax errors cause startup to fail. `homedash-glance map -mapping FILE -input FILE` runs one mapping on one input with the same sandbox, size limit and contract validation, and prints the result; a producer's tests use it to check what a mapping makes of their samples without a configuration.
- Mapping sandbox: implemented with gojq (`internal/mapping/jq`, implementing the core's `data.Mapper`); it cannot access environment variables, `input`/`inputs`, files, or the network. Each execution has a 1-second time limit and must produce exactly one value, subject to the same per-entry size limit. On failure, the Source reports `mapping_failed` and retains old data. jq error messages may quote input values, so the server log records only the kind of error, and `homedash-glance map` shows the full message; browsers receive a fixed message. Contract validation and envelope decoding errors are logged only on the server, with the place and the rule but never the value. Numbers are parsed as-is, without loss of precision for integers exceeding 2^53. There is no memory limit (gojq has no allocation hooks): mappings, like configuration, are trusted deployment code supplied by the operator. File data sources cannot configure mappings. Mappings are not sent to browsers.
- Reusable mappings are placed as recipes in `examples/recipes/<name>/` (one `.jq` file and one synthetic `input.json`); tests execute each recipe and validate its result against the contract.
- Contracts are embedded in the binary (`contracts.Files`) and used by the backend to validate envelopes and data. The validation interface is defined in the core (`data.Validator`), implemented by `contracts.Registry`, and injected in app.
- The browser obtains each Source's kind from public configuration. Widgets declare the kind accepted by each input. An input declaring a specific kind may bind only to root data and must not apply transformations. The host rejects binding to a Source of another kind and displays a configuration error in the card.
- TypeScript kind types are generated from contracts by `npm run kinds` (`web/src/kinds/`); `npm run check` verifies that they are up to date.
- Values derivable from kind data (day of the week, lunar calendar names, percentage price changes, trading-session status, grouping) are computed by pure functions in the frontend and are not sent by the producer.

### 6.7 Security Boundaries

- `server.listen` is required; the user decides which network segments are exposed. `server.allowed_hosts` is required. Trust boundary: anyone who can access the address and present a valid Host header can see all public data.
- WebSub deliveries are signed with a separate HMAC key for each subscription and include a timestamp to prevent replay. HomeDash exposes no unauthenticated write endpoint.
- HomeDash holds only the credentials its Connections name through `*_env`, and needs read access only; a producer's own upstream credentials stay with the producer.
- Contracts are the sole public boundary: the cache and browsers see only kind data.
- Credentials never appear in logs, error messages, or configuration sent to clients.
- Response headers: CSP `default-src 'self'` (to be confirmed after frontend technology selection); CORS is not enabled.
- Outbound HTTP: request only configured addresses; restrict redirects to other hosts; `http.Transport` does not read environment variables such as `HTTP_PROXY` (`Proxy: nil`).
- Limits: callback request body, payload, detail cache size, process memory, client count, and concurrent pull count.

## 7. Backend Modules

### 7.1 Module Responsibilities

| Module | Cohesive Responsibilities | Not Responsible For |
| --- | --- | --- |
| app | Composition, lifecycle, signal handling, startup and shutdown | Domain rules |
| config | Parsing, validation, references, defaults, public configuration | Networking and state |
| provider/http | Fetcher: protocol, authentication, parsing, cancellation, size limits | Caching, scheduling |
| provider/websub | Watcher: subscription, renewal, verification, signature validation, initial and fallback GET | Caching, scheduling |
| data | Acceptance rules, field adaptation, scheduling, state, subscriptions, detail cache (one package and one lock manage summary state) | HTTP encoding |
| transport/httpapi | Routing, Host validation, DTOs, SSE, callback delegation, detail API | Direct cache modification |

### 7.2 Fetcher

```go
type Sample struct {
    Payload    json.RawMessage
    Version    string     // Optional external monotonic version
    ObservedAt *time.Time // Optional
}

type Fetcher interface {
    Fetch(ctx context.Context) (Sample, error)
}
```

- Resolve configuration and credentials during construction; construction initiates no requests. Reuse `http.Client` within the same Connection.
- Honor context cancellation; limit response size with `io.LimitReader`.
- When there is only one implementation, call its constructor directly rather than creating a Registry.

### 7.3 Service Entry Points

```go
func (s *Service) Subscribe(ctx context.Context) (*Subscription, error)
func (s *Service) Detail(ctx context.Context, kind, key string) (DetailResult, error)
func (s *Service) Diagnostics() Diagnostics
func (s *Service) Close() error
```

- WebSub callbacks are delegated by transport to the provider/websub adapter, which writes to the core via Sink. Service exposes no public write interface.
- `Diagnostics()` serves `/status`: per-Source failure count, latest error, subscription status and expiration time, next refresh time, client count, and cache usage.

### 7.4 Logging

Use structured logging through the standard library's `log/slog`: `internal/app` builds one logger from the configuration's `log` and passes it to every module. Log a startup configuration summary (without credentials), new subscriptions (renewals at debug), a source that starts to fail, fails in another way or recovers (not every retry), every failed detail request, signature rejections (debug), and changes in connected client count. Nothing is logged while the summary lock is held.

## 8. Data Structures and Ownership

```go
type RefreshPolicy struct {
    Interval time.Duration
    Timeout  time.Duration
}

type CachedSample struct { // Immutable after construction
    Sample
    ReceivedAt time.Time
    ExpiresAt  *time.Time // nil means the sample never expires
}

type SourceState struct {
    Current   *CachedSample
    LastError *AcquisitionError
}

type sourceRuntime struct {
    nextRefresh    time.Time // Zero value means immediately due
    lastAttempt    time.Time
    failures       int
    lastPullError  *AcquisitionError // Diagnostics only
    dataGeneration uint64
    requestID      uint64 // 0 means no request is in flight
}
```

- Copy Payload once at the entry point using `bytes.Clone`; it is immutable thereafter. Snapshots are shallow copies of the map.
- `observed_at` accepts only RFC 3339. If parsing fails, discard the observation time and record the issue in Diagnostics; accept the data as usual.
- Freshness (Empty / Fresh / Stale) is derived from `Current` and `ExpiresAt`, not stored.
- Memory: `server.memory_limit_mib` sets the Go runtime's soft memory limit. Summary data needs no total limit of its own: each Source keeps one sample of at most 4 MiB (`too_large` beyond that). Each detail cache is an LRU measured in bytes (`cache_mib`, default 32); evict least recently used entries when the limit is exceeded, and do not cache individual entries exceeding the limit.

## 9. Synchronization, Scheduling, and Demand

### 9.1 Single Lock and Coalescing Subscriptions

A single core Mutex manages summary state. Each subscriber maintains a set of dirty Sources and a notification channel with capacity 1:

```go
// commit, under the lock:
s.rev++
s.states[id] = next
for sub := range s.subs {
    sub.dirty[id] = struct{}{}
    select { case sub.notify <- struct{}{}: default: }
}

// SSE handler, network writes outside the lock:
for {
    select {
    case <-ctx.Done(): return
    case <-heartbeat.C: writeHeartbeat()
    case _, ok := <-sub.notify:
        if !ok { return }
        batch := svc.drain(sub) // Retrieve the current revision and latest dirty Source states under the lock
        if batch.empty() { continue }
        if err := write(batch); err != nil { return }
    }
}
```

- Subscribe captures the snapshot, registers the subscriber, and increments the client count under the lock.
- The backlog is bounded by the number of Sources and cannot overflow; slow clients receive coalesced updates.
- Close removes the subscriber under the lock and then closes `notify`.
- The system guarantees synchronization of the latest state, not delivery of every intermediate state.

### 9.2 Demand

- `active := clients > 0` is computed at each scheduling pass, without a stored state machine. There is no grace period (the WebSub subscription lease effectively serves as one).
- When no browsers are connected, initiate no new pulls and renew no subscriptions; in-flight requests may complete within Timeout.
- If a client silently loses network connectivity, the server may take up to approximately 15 minutes (TCP retransmission timeout) to detect the failed connection, which continues to count toward demand in the meantime.

### 9.3 Scheduling Loop

```go
for {
    due, next, ok := s.plan(now) // Under the lock: compute active, due Sources, Watcher start/stop, and next wake-up time
    for _, d := range due { s.wg.Go(func() { s.refresh(ctx, d) }) }
    if ok { timer.Reset(time.Until(next)) } else { timer.Stop() } // Do not wake up when nothing is scheduled; avoid busy looping
    select { case <-ctx.Done(): return; case <-timer.C: case <-s.wake: }
}
```

- A single scheduling goroutine manages pulls, Watcher start/stop, and restarts with backoff.
- `Subscribe`, `Cancel`, `Accept`, and pull completion signal `wake` (capacity 1).
- Pull due condition: `active && requestID == 0 && !now.Before(nextRefresh)`.
- A semaphore limits concurrent network requests to 4; Timeout starts after acquiring the semaphore.

### 9.4 Scheduling Events

| Event | Handling |
| --- | --- |
| Successful acquisition / accepted data | Write to cache; clear LastError; reset failures to zero; if `pull` is configured, nextRefresh = now + interval |
| Acquisition failure | Retain cache; set LastError; increment failures; backoff = `min(5m, 10 × interval, 5s × 2^failures)` |
| In flight | Do not issue a duplicate pull for the same Source |

Public LastError means “current data acquisition failed”; the most recent pull error is retained only in Diagnostics.

## 10. Transport Implementation

- The Server retains `ReadHeaderTimeout`, `ReadTimeout`, `WriteTimeout`, and `IdleTimeout`. The SSE handler clears the write timeout using `http.ResponseController` and sets a per-write timeout before each write; call `Flush` after every message.
- SSE response headers: `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `X-Accel-Buffering: no`; do not apply gzip middleware to SSE routes. Detail responses are gzipped when the client accepts it: a whole price history is megabytes of digits.
- Under HTTP/1.1, browsers allow at most six connections per origin; using HTTP/2 through a TLS reverse proxy avoids this limitation.
- Shutdown order: first `svc.Close()` (close subscription notifications, cancel acquisition and timers, and wait for goroutines), then `srv.Shutdown(ctx)`.
- Development mode: a command-line argument specifies a disk directory from which to serve frontend static assets instead of embedded assets; `allowed_hosts` and CSP must include the development server address.

## 11. Frontend

### 11.1 Data Management

```ts
interface ClientStore {
  replace(snapshot: Snapshot): void;   // Full replacement, including configuration; start a new synchronization epoch
  merge(update: Update): void;         // Merge by Source
  get(sourceId: string): SourceState | undefined;
  subscribe(sourceId: string, listener: Listener): () => void;
}
```

- Revisions must be strictly increasing within a synchronization epoch; otherwise close the connection and reconnect.
- Retain the last state when disconnected and display Reconnecting / Disconnected.
- Correct clock skew using `server_time`; derive Freshness from `expires_at`. The Store maintains only one setTimeout targeting the earliest expiration time.
- A Widget subscribes only to the Sources it depends on.

### 11.2 Connection Lifecycle and Background Tabs

| Platform | Behavior When Backgrounded / Hidden |
| --- | --- |
| Desktop browsers | JS and connections continue running; timers are throttled. Prolonged backgrounding may result in freezing or discarding the tab |
| iOS / iPadOS Safari | JS is suspended shortly after backgrounding or screen locking; connections are disconnected or become zombie connections |
| Android Chrome | Background tabs are frozen after a period of time |

Principle: make decisions based on page state, not the operating system; do not use User-Agent detection. Mechanisms:

1. **Single reconnection mechanism**: call `close()` on any `error` event and let the client manage reconnection. Each EventSource object corresponds to one stream only. Reconnect with exponential backoff from 1s to 30s plus random jitter.
2. **Heartbeat watchdog**: if no message arrives for more than three heartbeat intervals, close the connection and reconnect.
3. **Delayed disconnection when hidden**: start a timer when the page becomes hidden (`client.hidden_disconnect`, default 5 minutes, sent with the snapshot; a page hidden before its first snapshot starts the timer then, and gives up after 5 minutes without one); close the connection when it expires. Cancel the timer when the page becomes visible again, and reconnect immediately if the connection is closed or the watchdog has timed out.
4. **Freeze**: close the connection on the Page Lifecycle `freeze` event and reconnect on `resume`.
5. **Recovery**: reconnect immediately and bypass backoff upon `online`, or upon `pageshow` when `persisted` is true.
6. **Per-device override**: a “Keep connected” toggle is stored in localStorage and defaults to off.

### 11.3 Page Model

```text
Dashboard (single page, configuration-driven Widget layout)    #/
Markets (every instrument as a card)                           #/markets
 └ Instrument, opened by its id, default View                  #/markets/qqq
     ├ View: Price                                             #/markets/qqq/price
     ├ View: Elder Impulse                                     #/markets/qqq/elder
     └ View: …
```

- Hash-based routing supports bookmarks and browser back navigation.
- Views are statically registered in code (View registry), with each View declaring its required detail data. Request details on demand upon entering a detail page. Views within the detail page share the same dataset; switching Views initiates no requests.
- An id names the same instrument in every quote source. When several sources carry it, the page shows the quote with the latest `as_of`.
- The daily bars are the detail whose contract is `homedash.bars`. A contract has at most one detail, so no configuration names it again. Without one, only `1D` and `1W` are offered.
- The day in progress is drawn from the quote as an unfinished bar.
- `idle_return` applies to the Dashboard only; a Markets page stays open.
- `markets.views` limits a View to categories of instrument (`elder: [stock]`), by the quote's `category`. A View not named is offered for all; the default View, the registry's first, always is. An address naming a View that is not offered opens the default. A name that is no View it can limit is reported on the instrument page.
- The page model and the Views are defined in code; which categories a View is offered for is configuration.

## 12. Data Binding and Transformation

```ts
interface BindingSpec {
  source: string;
  path?: string;              // JSON Pointer into kind data; defaults to the entire document
  observed_at_path?: string;  // Optional: observation time of this particular field
  transforms?: TransformSpec[];
}

type TransformSpec =
  | { type: "number" }
  | { type: "scale"; factor: number }
  | { type: "offset"; value: number };

interface BindingResult<T> {
  hasValue: boolean;
  value?: T;
  freshness: "empty" | "fresh" | "stale";
  issue?: "missing" | "invalid" | "acquisition";
  observedAt?: string;
}
```

- `observed_at_path` allows each field to retain its own observation time when a Source aggregates multiple entities (e.g., when an individual sensor goes offline).
- `number` does not use `Number()`: accept JSON numbers directly; for strings, trim leading and trailing whitespace, match a strict decimal regular expression, and then check `Number.isFinite`. Treat all other values (including strings such as `unavailable`) as invalid.
- Display precision is controlled by the Widget's `precision` option using `Intl.NumberFormat`. Do not provide `round`, `string`, or `fallback`.
- Distinguish missing fields from valid null values; access only own properties.
- Implement JSON Pointer and Freshness separately in Go and TypeScript, using shared test vectors to ensure consistency.

## 13. Widgets, Views, and Charts

### 13.1 Widget

```ts
interface WidgetDefinition<TInput, TOptions> {
  type: string;
  inputSchema: Schema<TInput>;
  optionsSchema: Schema<TOptions>;
  component: Component<{ input: TInput; options: TOptions }>;
}
```

- The Widget Registry is a static registry. The Widget Host loads definitions, subscribes to data, performs bindings, and validates inputs and options. Display configuration errors in the card's location if the type or options are invalid.
- Each Widget has its own error boundary.
- A specialized Widget's input model is the standard structure for that category of data. Different data sources either emit that kind natively or convert to it through jq mappings or external adapters.
- The implementation approach for input and option validation (custom code or a validation library) will be determined during frontend technology selection.

### 13.2 Chart Abstraction

Chart libraries are isolated behind the Chart component. Widgets and Views use only the Chart component and the unified series structure, without calling chart libraries directly.

```ts
type Point  = [t: number, v: number | null];
type Candle = [t: number, o: number, h: number, l: number, c: number, vol?: number | null];

interface Series {
  kind: "line" | "area" | "histogram" | "candle";
  data: Point[] | Candle[];
  color?: string | ((i: number) => string);   // Per-point coloring, e.g., Elder Impulse
}

interface ChartSpec {
  series: Series[];
}

interface ChartRenderer {
  mount(el: HTMLElement, spec: ChartSpec): ChartHandle;
}

interface ChartHandle {
  update(spec: ChartSpec): void;
  resize(): void;
  destroy(): void;
}
```

- `lightweight-charts` (Apache 2.0) is the only Renderer. Its types, colours, times and events stay inside the adapter, loaded with dynamic `import()`. Replacing the library means one new adapter and the line that loads it. A registry comes only with a second Renderer.
- Interfaces contain only capabilities common to the libraries. Library-specific functionality is first added to the interface.
- Time is standardized to Unix seconds. Indicators are calculated using pure functions outside the Chart component.

### 13.3 Elder Impulse View

- Data: `homedash.bars` detail, approximately 3,500 completed daily OHLCV bars (covering 700 weekly bars), acquired in one request. Switching between daily and weekly bars initiates no requests.
- Display the most recent 500 bars; use approximately 200 additional preceding bars for EMA13 and MACD(12,26,9) warm-up.
- Weekly bars are aggregated from daily bars in the browser: use the exchange's time zone, with Monday through Sunday as one week; take the first day's open, the highest high and lowest low, the last day's close, and the sum of volumes (null for exchange rates). Do not fill in holidays. Mark the current week as in progress. Shared test vectors cover holiday weeks, weeks spanning year boundaries, and weeks in progress.
- Instruments: the categories `markets.views` names for `elder`. It needs closes only, so any category works. Futures use continuous contracts; note on the page that rollover gaps affect indicators. Prices are split-adjusted but not dividend-adjusted, consistent with summary data.

### 13.4 Signals (planned)

- Rules that mark data automatically, and the notifications the same rules send, are evaluated by a producer, not by HomeDash. They must run with no browser connected, while HomeDash works only when one is (Section 9.2), and HomeDash writes nothing upstream.
- The producer publishes each rule's results as generic signals: facts any reader can use, not a HomeDash display. HomeDash reads them as a kind and draws them on the instrument chart; it neither evaluates rules nor sends notifications.
- Rules use the same indicators the frontend draws. Their definitions are fixed by `testdata/indicators/vectors.json`; once a producer implements them, those vectors become a contract's rule vectors, so both programs run the same file.
- The signal kind and its contract are written first, when the work starts.

## 14. External Systems

- **Producers**: any program that serves a kind natively, through a Source's jq mapping, or through an external adapter (Section 6.6), over HTTP pull, WebSub, or a file. The product names none.
- **Device control**: a future independent Action channel with its own contract (Section 1.3).

## 15. Code Organization

```text
homedash-glance/
├── cmd/homedash-glance/main.go
├── internal/
│   ├── app/app.go
│   ├── config/{config,load,validate}.go
│   ├── data/{types,service,source,accept,envelope,scheduler,state,subscription,detail}.go
│   ├── mapping/jq/jq.go
│   ├── provider/http/{config,fetcher}.go
│   ├── provider/file/file.go
│   ├── provider/websub/{config,watcher,verify,signature}.go
│   └── transport/httpapi/{server,host,events,websub,details,status,dto}.go
├── web/src/
│   ├── app/{bootstrap,router}.ts
│   ├── data/{protocol,client,store,details}.ts
│   ├── binding/{types,resolve,transforms}.ts
│   ├── widgets/{types,registry,WidgetHost,metric,status,table,...}/
│   ├── views/{types,registry,parts,price,elder}.ts
│   ├── markets/{MarketsPage,InstrumentPage,Controls,Summary,drawing,quotes}
│   ├── components/{Segmented,RangeSwitch,Switch,LanguageSwitch}
│   ├── chart/{types,Chart,renderers/lightweight}/
│   ├── market/{quote,range,format,today,weekly,indicators}.ts
│   ├── dashboard/{DashboardView,Layout}/
│   └── theme/
├── testdata/{protocol,pointer,freshness,weekly,indicators}/   # Shared by Go and TS
├── config.example.yaml
└── go.mod
```

## 16. Extensibility Validation

| New Requirement | Expected Changes | Remains Stable |
| --- | --- | --- |
| New producer or data source | Configuration, and a mapping if its format is not a kind | Core, protocol |
| Switch to another weather API | jq mapping for the affected Source | Widget |
| New acquisition mechanism | One Provider (Fetcher / Watcher) | Core, Binding |
| Real-time details | Parameterized Sources and per-Source reference counting | Fetcher, Widget |
| New Widget / View | Implementation, registration | Backend |
| New chart library | One Renderer | Widget, View, data structures |
| Multiple Dashboards | Configuration and routing | Core, protocol |
| Replace SSE with WebSocket | Transport, Data Client | Core subscriptions, Widget |
| Device control | Independent Action channel with its own contract, authorization | Read-only state commits |

## 17. Testing and Acceptance

The last column names the tests that cover each scenario. A scenario marked
“None” has no test, for the reason given.

| Scenario | Expected Behavior | Tests |
| --- | --- | --- |
| Startup with no browsers | Empty cache, no subscriptions, no requests | `TestPullOnlyWhileWatched`, `TestWatcherFollowsClients` |
| First browser connects | Subscribe, GET initial data after verification, push it to the browser | `TestSubscribeGetAndPush`, `TestPullOnlyWhileWatched` |
| Concurrent connections | Subscribe only once per Source, with at most one pull in flight | `TestClientsShareOneFetchAndShutdownCancelsIt`; one Watcher per Source by construction |
| Verification does not arrive within 30 seconds | `subscribe_failed`, retry with backoff, visible in Diagnostics | `TestVerificationDeadline`, `TestWatcherFailureRestartsWithBackoff` |
| GET result arrives after a newer push delivery | Discard the older version | `TestWatcherFollowsClients`, `TestEqualVersionConfirms` |
| Invalid signature / timestamp outside the 5-minute tolerance / obsolete key | Reject delivery; cache remains unchanged | `TestSignatureVectors`, `TestReturnAfterExpirySubscribesAnew` |
| All browsers disconnect | Stop renewing subscriptions; continue accepting deliveries until expiration | `TestSubscribeGetAndPush`, `TestWatcherFollowsClients` |
| Browser returns before subscription expiration | Renew with the same secret; do not reread data | `TestRenewKeepsSecretAndSkipsGet` |
| Browser returns after subscription expiration | Resubscribe and read data | `TestReturnAfterExpirySubscribesAnew` |
| One push delivery is missed | Recover via fallback GET | `TestResyncRecoversMissedPush` |
| Pull failure / max_silence exceeded | Retain old data and mark it as erroneous or stale | `TestFailureKeepsDataAndBacksOff`, `TestExpired`, `freshness.test.ts` |
| Expiration based on observed_at | Previously observed data retrieved from upstream is correctly displayed as stale | `TestPrepare`, `TestExpired` |
| Subscribe concurrent with commits | No missed changes; revision increases | `TestSubscribeDuringCommits` |
| Empty batch in coalescing subscriptions | Do not send it | `TestSubscribeThenCoalescedUpdates` (the core); the skip in `events.go` is kept by review |
| Slow client | Coalesce updates without blocking other clients | `TestSubscribeThenCoalescedUpdates` |
| Nothing scheduled | No busy looping | `TestNoWakeupWithoutClients` |
| Invalid Host | 403 | `TestHostCheck` |
| Unknown path under `/api/` | 404 JSON | `TestUnknownAPIPathIsJSON404` |
| Concurrent detail requests | Coalesce into one upstream request; return 304 when ETag is unchanged | `TestDetailCoalesces`, `TestDetails` in `httpapi` |
| Detail cache exceeds limit | Evict the least recently used entries | `TestDetailCache` |
| Shutdown | Cancel requests and timers; no goroutine leaks | `TestClientsShareOneFetchAndShutdownCancelsIt`, `TestEventsSnapshotHeartbeatAndClose` |
| Input or snapshot modified externally | Internal cache remains unchanged | `TestCacheIsIsolated` |
| Public boundary | Do not expose credentials, addresses, or raw error messages | `TestPublicConfig`, `TestMappedRejectionDoesNotQuoteData` |
| Contract violation / kind or version mismatch | The affected Source reports `rejected` or `contract_mismatch` and retains old data | `TestPrepare`, `TestMismatchNamesBothVersions`, `TestEqualVersionConfirms` |
| build_id changes | Reload the page once | `client.test.ts`, `lifecycle.test.ts` |
| JSON null / false / 0 / missing | Clear, distinct behavior for each case | `resolve.test.ts`, `jsonptr.test.ts` |
| number transformation | `""`, `null`, `"0x1A"`, and `unavailable` are invalid | `resolve.test.ts` |
| Weekly bar aggregation | Holiday weeks, weeks spanning year boundaries, and weeks in progress follow the rules | `weekly.test.ts` |
| Indicators | EMA, MACD and Elder Impulse match the shared vectors | `indicators.test.ts` |
| Local Binding error | Does not affect other Widgets | `WidgetHost.test.tsx` for configuration errors; none for a widget that throws, because the error boundary needs a DOM |
| Heartbeat watchdog / hidden disconnection / freeze / online / pageshow | Close or reconnect according to Section 11.2 | `client.test.ts`, `lifecycle.test.ts` |
| Server recovers after returning a non-200 response | Client reconnects with backoff | `client.test.ts` |

- Scheduling and race tests use `testing/synctest` and channel-based Fake Fetcher / Fake Watcher implementations. HTTP, SSE, and WebSub callback tests use `httptest`.
- Protocol, JSON Pointer, Freshness, weekly bar aggregation, and indicators use shared vectors in `testdata/`.
- At a minimum, run `go test ./...`, `go test -race ./...`, and `go vet ./...`.

## 18. MVP and Implementation Sequence

1. Freeze the contracts: producer contract (Section 5), configuration format, golden protocol files, and invariant tests.
2. Implement the data core: state, acceptance rules, field adaptation, coalescing subscriptions, and scheduling loop.
3. Implement provider/websub, provider/http, SSE, detail API, status and health checks.
4. Connect producers: kinds served natively or through mappings, and a WebSub hub where push is needed.
5. Implement the frontend: Data Client (including Section 11.2), Store, Binding, Widget Host, basic Widgets, Dashboard, routing, instrument details, Chart component, and Elder Impulse View.
6. Extend according to actual requirements.

## 19. Architecture Decision Records

| ID | Decision | Status |
| --- | --- | --- |
| ADR-001 | Aggregation and visualization, without long-term data management | Decided |
| ADR-002 | Empty cache at startup; registration of any consumer triggers cache preparation and push delivery | Decided |
| ADR-003 | Centralized server-side acquisition and push delivery to browsers | Decided |
| ADR-004 | No database; in-memory cache; process memory budget of 300 MiB | Decided |
| ADR-005 | Modular monolith, lightweight Ports and Adapters, single binary | Decided |
| ADR-006 | Fetcher / Watcher capabilities; no Registry when there is only one implementation | Decided |
| ADR-007 | Source-level JSON, standardized metadata, no unified domain model | Decided |
| ADR-008 | Separation of Sample / State / Runtime / DTO; immutable CachedSample | Decided |
| ADR-009 | Observable State Store, single lock, coalescing subscriptions | Decided |
| ADR-010 | Accept by external version when available; otherwise resolve races using requestID and data generation | Decided |
| ADR-011 | `active = clients > 0`, no grace period | Decided |
| ADR-012 | HTTP + SSE; snapshot / update / heartbeat | Decided |
| ADR-013 | Binding + Widget Host + static registry | Decided |
| ADR-014 | JSON Pointer and limited transformations | Decided |
| ADR-015 | `fields` replaces `expose`: combine field adaptation and public filtering | Superseded by contracts and kinds |
| ADR-016 | Minimal consumer-side interfaces | Decided |
| ADR-017 | Express capabilities through configuration blocks rather than a mode field | Decided |
| ADR-018 | Watcher contract; WebSub adapter as the first implementation | Decided |
| ADR-019 | Data read only from producers through kind contracts; the product names no producer and writes nothing upstream; device control gets its own channel | Decided |
| ADR-020 | WebSub subscriptions between producers and HomeDash, signed using Standard Webhooks; remove Ingest | Decided |
| ADR-021 | Do not unsubscribe; allow subscriptions to expire naturally at the end of their leases | Decided |
| ADR-022 | Separate summary and detail paths; request and cache details on demand | Decided |
| ADR-023 | Deliver public configuration with the snapshot | Decided |
| ADR-024 | Client connection lifecycle governed by page state | Decided |
| ADR-025 | `listen` and `allowed_hosts` are required | Decided |
| ADR-026 | Page model: single Dashboard + instrument details + View registry, defined in code | Decided |
| ADR-027 | Chart library isolation: Chart component + one Renderer adapter | Decided |
| ADR-028 | Calculate indicators and aggregate weekly bars in the frontend using pure functions | Decided |
| ADR-029 | YAML configuration, `version: 1`, no backward compatibility | Decided |
| ADR-030 | Use synctest for testing; do not inject a Clock | Decided |
| ADR-031 | Rules and notifications are evaluated by a producer and published as signals; HomeDash only draws them | Decided, not implemented |

## 20. Open Decisions and Risks

- Widget option validation is implemented manually by each Widget's `parseOptions`, without a validation library. The frontend framework is settled: React + TypeScript (mature and most widely used), with Vite for builds, Vitest for tests, and Biome for checks. `web/dist` is not checked into the repository; `make build` builds the frontend before compiling the binary.
- A producer's hub and the subscriber must be deployed against the same version of the WebSub contract.
- The YAML parsing library is a new dependency; its maintenance status must be confirmed.
- If a client silently loses network connectivity, the server may take up to approximately 15 minutes to detect it; the connection continues to count toward demand in the meantime.
- WebSub deliveries depend on clock synchronization between producers and HomeDash (5-minute timestamp tolerance).
- In the first release, every browser receives all public Sources. Multi-user isolation requires changes to authentication and subscription design.
- No compilation, Race Detector run, performance benchmarking, or hands-on evaluation of third-party projects has been performed for this document.

## 21. Conclusion

The backend core consists of summary caching, a scheduling loop, the WebSub subscription adapter, coalescing broadcasts, and detail caching, with correctness governed by the ten invariants in Section 6.3. The frontend consists of a Data Client, Store, Binding, three registries (Widget / View / Chart), and routing. Producers are any programs that speak the contracts in Sections 5 and 6.6. Adding data sources, components, chart libraries, or communication mechanisms requires changes only to the corresponding adapters or registry entries, not to the core.

## Appendix A: Reference Projects

| Project | Design Ideas Adopted | Reasons Not to Adopt Wholesale |
| --- | --- | --- |
| [Glance](https://github.com/glanceapp/glance) | Go, on-demand acquisition, configuration-driven design, lightweight deployment | Data acquisition and presentation are relatively tightly coupled within Widgets |
| [Smashing](https://github.com/Smashing/smashing) | Scheduled jobs, HTTP Push, SSE | Distributes by Widget identifier; this project distributes by Source |
| [Grafana](https://grafana.com/docs/grafana/latest/fundamentals/dashboards-overview/) | Separation of data sources, Transformation, and Panel | No need for a query platform, plugin framework, or alerting |
| [Node-RED Dashboard 2.0](https://dashboard.flowfuse.com/contributing/guides/state-management.html) | Server and client state synchronization | Ties the dashboard to one flow engine; HomeDash names no producer |
| [MagicMirror²](https://docs.magicmirror.builders/) | Module lifecycle | Do not adopt the vertical structure tying Widgets to their backend |
| [WebSub](https://www.w3.org/TR/websub/) | Subscriptions, verification handshake, leases | Use the Standard Webhooks approach for signatures instead |
| [Standard Webhooks](https://www.standardwebhooks.com/) | Signatures and timestamp-based replay protection | Does not cover subscription management |

## Appendix B: Changes from v0.4 to v0.5

| v0.4 | v0.5 |
| --- | --- |
| Producer-specific integrations | Any producer through kind contracts; HomeDash holds only its Connections' credentials |
| Ingest push endpoint and push token | Removed; replaced by WebSub subscriptions and callbacks |
| External versions removed | Restore monotonic versions for producer topics; use versions to accept out-of-order GET results and push deliveries |
| Expiration = receipt time + TTL | Expiration = observed_at (when available) + TTL |
| `expose` allowlist, without array indexing | `fields` field adaptation, with array indexing and `fields: all` |
| All data enters Sources | Separate summary and detail paths; on-demand detail requests and LRU caching |
| Multiple `dashboards` | Single `dashboard`; page model and View registry defined in code |
| No chart abstraction | Chart component + one Renderer adapter |
| No Host validation | Required `allowed_hosts`, protection against DNS rebinding |
| Heartbeat interval hardcoded in client | Heartbeat interval supplied in snapshot |
| Two concurrent reconnection mechanisms | Client-managed reconnection only; snapshot starts a synchronization epoch |
| Coalescing subscriptions may send empty batches | Do not send empty batches |
| Scheduler may busy-loop when nothing is scheduled | Stop the timer when nothing is scheduled |
| Watcher includes `Fail` | Report failures only through errors returned by `Run`; `Accept` follows the same processing path |
| Uniform backoff cap | Cap at `min(5m, 10 × interval)` |
| No memory budget | Soft limit of 300 MiB by default; individual entry 4 MiB; detail caches bounded by bytes |
| No Binding-level observation time | Add `observed_at_path` to Binding |
| No `freeze` handling | Close the connection upon `freeze` |
| Outbound requests may use environment-configured proxies | `Proxy: nil` |
| No logging conventions | `log/slog` |
| No development mode | Serve frontend static assets from disk |
| No configuration version | `version: 1`, no backward compatibility |
| No Elder Impulse | Section 13.3 |
