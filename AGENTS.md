# AGENTS.md

homedash-glance is a public, glanceable live dashboard for any screen. A
single Go binary reads data from any producer that speaks its contracts,
keeps summary data in memory and pushes it to browsers over SSE. Read the
[architecture](docs/architecture.md) before changing behaviour. It
describes the target design, not finished functionality.

The global rules apply here. This file adds only what is specific to this
repository.

## Product, not deployment — mandatory

homedash-glance is used by people other than its author. The product knows
no particular producer, host or home.

- The core names no producer. n8n, Home Assistant or a weather API are
  producers like any other; which ones a deployment uses is its
  configuration.
- Customisation is configuration, a mapping or a plugin, never a change to
  the product's code.
- Deployment data (configuration, mappings, layouts, images, plugins) lives
  outside the repository and reaches the program through configured paths.
  The program reads it and never writes it.

## Data in the repository — mandatory

The repository holds code, contracts and invented examples only.

- Secrets reach the program only through `*_env` settings. No file in the
  repository holds a secret, a token or a real address.
- Use invented data in tests, examples and docs: sources `example_weather`,
  `example_quotes`; instruments `AAA`, `BBB`; hosts `dash.example.test`,
  `n8n.example.test`.
- Never copy real payloads, instruments, hostnames or IPs from a running
  producer.

## Language — mandatory

Everything written into the repository is in English: documentation,
code, identifiers, comments, commit messages, test names, and log and
error text. The exceptions:

- Data is written in the language of what it describes. Data about
  China (lunar dates, solar terms, Chinese holidays, Chinese names) is in
  Chinese; all other data, invented examples included, is in English.
- Text shown to users lives in the locale catalogs, one per supported
  language (`en`, `zh-CN`), each in its own language.
- Test data whose point is non-ASCII text may use any script.
- Anything else in another language needs the user's explicit
  instruction for that text.

This covers the repository, not the conversation: answer the user in
their language.

## Scope of action — mandatory

Code and build artifacts are an agent's to change. Anything beyond the
project's own development and deployment needs the user's explicit
permission for that action, given in this conversation, every time. A
broad instruction ("configure it", "do it") does not cover it.

Allowed without asking:

- Change source, contracts, tests, docs and build artifacts in this
  repository, and in another repository the user named for the task.
- Build, test and run the program for development on this machine, using
  the repositories and the session scratchpad.
- Deploy this project's own parts to the dev host when the task needs it,
  into what the project already owns there (for example the homedash
  workflows and data tables in the dev n8n).

Needs permission first:

- This machine: system or user settings, the Keychain or any credential
  store, login items, shell profiles, global tool configuration (git, npm,
  Go), installing or removing software, and files outside the
  repositories and the scratchpad.
- The dev and test hosts: host settings, Docker networks, containers and
  services the project does not own, their configuration and environment
  files, restarts of shared services, and anything of another developer.
- Any other program's configuration: Home Assistant, n8n settings beyond
  this project's workflows and tables, browsers, editors.
- Creating, storing, rotating or revoking credentials and tokens.

When a step needs one of these, stop, say exactly what would change and
where, and wait. An unauthorised change already made is reported at once,
and undone only with the user's agreement.

## External interfaces — mandatory

- **Every exchange with another program goes through a contract.** A
  contract is a machine-checkable definition: a JSON Schema 2020-12 for
  each message or document, rule vectors for behaviour, and valid and
  invalid samples. Prose may explain a contract; it never defines one.
  Unformatted agreements are ambiguous and are not allowed. This covers
  producers, the configuration file, plugins and layouts.
- **No code is written against prose.** Code that reads or writes another
  program's data names the contract and version it implements, and its
  tests run that contract's samples. When the contract does not exist yet,
  write it first.
- **A contract has one owner.** The program that defines the data owns its
  contract; others read it. Owner, producer and consumer are stated in the
  contract's `contract.yaml`.
- **Contracts owned here live in `contracts/`**, one directory each: its
  `contract.yaml`, schema, rules and vectors, `valid/` and `invalid/`
  samples. The directory is the list; there is no second index. What a
  schema cannot say, unique values and references between fields, is
  declared in `contract.yaml` (`unique`, `references`) and checked by the
  same code in `contracts/contracts.go`, never by hand. Shared
  types (times, dates, time zones, `Series`, availability) live once in
  the common schema and are referenced, never repeated.
- **Field rules.** Every field is required; `null` means unknown or
  unavailable. Fields a consumer can compute are not sent. Extra fields
  are allowed and ignored. Times are RFC 3339 UTC, dates `YYYY-MM-DD`,
  time zones IANA names, ids `[a-z0-9-]+` and stable. A quantity's unit is
  fixed in its contract; only a generic kind such as `homedash.sensor`
  carries a unit per item. Display units are the frontend's choice.
- **Version changes require explicit approval every time.** Change the
  current format in place, including breaking changes. Keep only the latest
  behaviour. Before upgrading any version (product, contract, configuration,
  API, dependency or tool), obtain approval for that specific upgrade.
  Supporting an older version requires separate explicit approval. This
  includes aliases, fallback paths, adapters and migration endpoints.
  Approval for a feature or a coordinated change grants neither permission.
  Each contract has one integer version. A version mismatch fails only the affected source, with an error that names both
  versions and the possible fixes.
- **Releases are git tags.** Other programs take contracts at a tag, or
  from `homedash-glance contracts export` when offline.

## Data model — mandatory

- **Every sample is a kind.** A kind is a contract for one domain of data
  (`homedash.weather`, `homedash.calendar`, `homedash.quote`,
  `homedash.sensor`, `homedash.news`, later `switch`, `layout`), or a plugin's own kind
  named `<plugin>.<kind>`. A kind's data is collection metadata plus an
  `items` array; each item has a unique `id`, and array order is display
  order. Nothing that is not a kind enters the cache.
- **The envelope.** Every sample carries `contract`, `contract_version`,
  `data_version`, `observed_at`, `max_silence_seconds` and `data`.
  Expiry is `observed_at` plus `max_silence_seconds`, as the producer
  promises; no deployment copies that promise into a TTL.
- **Three ways in.** A producer speaks a kind natively (the default, no
  mapping); a source's jq mapping turns another format into one; or an
  external adapter does. There are no backend plugins.
- **HomeDash writes nothing upstream.** It subscribes and reads. The only
  outbound writes are WebSub subscribe requests. Control actions, when
  they come, get their own contract and are separate from data.
- **Subscriber first.** Nothing is fetched or subscribed until a browser is
  connected. `active = clients > 0`, with no grace period. Leases are
  renewed only while active and expire naturally; HomeDash never
  unsubscribes.
- **One path into the cache.** Every sample, pulled, pushed or read from a
  file, goes through `Sink.Accept`: size limit, JSON check, mapping,
  contract validation, version check, commit. Nothing else writes the
  cache. Detail responses are validated the same way.
- **One accept rule.** The larger `data_version` wins; an equal one
  confirms the current sample without replacing it. One function owns it.
- **Derived over stored.** Freshness, expiry and `active` are computed
  from stored facts, never stored.
- **Full replacement.** A sample replaces the source's data; there are no
  partial merges.
- **Summary and detail are separate paths.** Summary data is cached and
  pushed over SSE. Detail data is fetched on request into a byte-bounded
  LRU and never pushed.
- **Display computation is frontend pure functions.** Indicators, weekly
  bars, labels and anything else computable from a kind's data are
  computed in the browser. The backend never computes them.
- **Configuration is YAML `version: 1`** with a JSON Schema in
  `contracts/`. The schema owns structure; `config.Validate` owns
  references and meaning. Formats change in place, with no aliases or
  compatibility shims. The approval rule above applies even to breaking changes.

## Code structure — mandatory

- **Backend layers.** `cmd/homedash-glance` calls `internal/app`, the only
  composition root. `internal/data` is the core: it imports only the
  standard library and `internal/jsonptr`, never HTTP, SSE, YAML, a schema
  validator, jq or a provider. Contract validation and mapping are
  interfaces in the core, implemented in adapters and injected by the app.
  `internal/provider/*` and `internal/transport/*` import `internal/data`,
  never each other. `internal/config` parses and validates; it never does
  network I/O or holds runtime state.
- **One lock for summary state.** `internal/data` guards summary state with
  one lock. No network I/O, JSON parsing, validation, mapping or blocking
  send happens while it is held.
- **Adapters do not reconnect.** A Watcher reports failure only by
  returning from `Run`; the core owns backoff and restarts.
- **State belongs to a value.** Runtime state lives in `Service` and the
  values it builds. Package-level values are constants or registries only.
- **Kinds go behind a registry.** Widgets, Views, Chart Renderers and data
  kinds each have one interface and one registry. Generic code iterates the
  registry and never switches on a kind. A Fetcher has one implementation
  and no registry until a second exists.
- **Mappings are sandboxed.** jq runs with no environment access and a
  time limit. Mappings never reach the browser.
- **Frontend is React + TypeScript**, built with Vite. Client state lives
  in one `Store` (`web/src/data/store.ts`); components read it through
  `useDash`. Only `web/src/data/client.ts` opens an `EventSource`.
- **Frontend layers.** `web/src/data/` owns the protocol, connection and
  store; `binding/` turns source data into widget input; `widgets/`,
  `views/` and `chart/` render. Widgets, views and renderers never fetch,
  subscribe or read the store directly; their host passes input in.
- **Widgets declare their kinds.** A widget is one file with
  `defineWidget` (the kind each input accepts, a hand-written
  `parseOptions` and its component) plus one entry in
  `web/src/widgets/registry.ts`. The host refuses a binding whose source
  declares another kind. Kind types are generated from the schemas, never
  written by hand.
- **Plugins are ES modules from `plugins_dir`.** A plugin declares its id,
  version and plugin API version, and may bring widgets, kinds and mapping
  recipes. Plugins share the host's React through an import map, follow
  the same rules as built-in widgets, and are never loaded from a remote
  URL. The plugin API is a contract.
- **Text is in catalogs.** User-visible text, including tables such as
  weather code names, lives in locale catalogs (`en`, `zh-CN`) and is
  chosen by `client.locale`. Components never hold display strings.
- **Hosts fetch, widgets render.** A widget that throws or gets invalid
  input shows an error in its own place and leaves the page working.
- **Chart libraries stay behind renderers.** Only files under
  `web/src/chart/renderers/<lib>/` import a chart library, and they are
  loaded with dynamic `import()`.
- **Shared test vectors.** Behaviour that both Go and TypeScript implement
  inside this repository (JSON Pointer, page fit, freshness, weekly bars) is tested
  from the same files in `testdata/`. Behaviour shared with other programs
  is a contract.

## Ownership

Look here before writing a helper, a loop or a type. A second caller of
something without a row adds the row and its owner in the same change.

| To do                             | Use                                      | Do not write                         |
| --------------------------------- | ---------------------------------------- | ------------------------------------ |
| Load and stage plugins | `internal/plugin.Load` | mutate the live registry during validation |
| Read a deployment file safely | `internal/regular.Tree` | unchecked path joins or symlink traversal |
| Write summary state               | `Sink.Accept`                            | direct cache writes from a provider  |
| Decide whether a sample wins      | the accept rule in `internal/data`       | version checks elsewhere             |
| Compute expiry and freshness      | `internal/data` constructors and methods | a stored freshness flag              |
| Check data against a contract     | the injected contract validator          | hand-written shape checks            |
| Resolve plugin mappings | `Source.RecipeOwner` and `plugin.Catalog.Recipe` | join a mapping path supplied by the user |
| Turn a foreign format into a kind | the source's jq mapping                  | per-source code                      |
| Read a deployment file            | a `file` source or `/files/` (assets_dir) | reads of deployment paths elsewhere  |
| Type a kind in TypeScript         | types generated from `contracts/`        | hand-written interfaces              |
| Show text to a user               | the locale catalog                       | string literals in components        |
| Outbound HTTP                     | the shared `http.Client` per Connection  | a new client or `http.DefaultClient` |
| Resolve WebSub grant bounds | `contracts.WebSubLease` from the message schema | local min/max copies |
| Widget sizes and page capacity | `contracts.WidgetSizes` from the common schema | a size table in code |
| Compare secrets and signatures    | `hmac.Equal`                             | `==` on secrets                      |
| Logging                           | `log/slog`                               | `log` or `fmt` to stderr             |
| Tests that use time               | `testing/synctest`                       | `time.Sleep` in tests                |

## Changing code

- **Look before writing — mandatory.** Check the Go standard library first:
  `slices`, `maps`, `cmp`, `strings`, `bytes.Clone`, `encoding/json`,
  `net/http.ResponseController`, `container/list`, `log/slog`. In
  TypeScript: `Array.prototype` methods, `structuredClone`, `URL`, `Intl`.
- A new dependency is the user's decision, presented with its maintenance
  state and what breaks without it. Agreed: `santhosh-tekuri/jsonschema`
  (Go validation), `itchyny/gojq` (mappings), `json-schema-to-typescript`
  (dev, type generation), `@vitejs/plugin-legacy` with `terser` (dev,
  the legacy page for old TV browsers).
- A function stays within 60 lines, unless it is one flat table.
- Run `make check` before every commit: `go vet`, `gofmt`, `go test -race`
  and, in `web/`, `npm run check` (generated kinds current, Biome,
  Vitest, type check, build). `npm run kinds` regenerates the kind types
  after a contract changes.
  `npm run format` applies Biome's fixes.

## Guards

Guarded now:

- Function length: `TestFunctionLength` in `internal/guard`, limit 60
  lines. Never raise the limit.
- Frontend function length: Biome rule `noExcessiveLinesPerFunction` with
  `maxLines: 60` in `web/biome.json`.
- Whole-kind bindings require the declared kind and untransformed root: `WidgetHost.test.tsx` in `web/src/widgets`.
- Widget types are unique: `registry.test.ts` in `web/src/widgets`.
- Core imports: `TestCoreImports` in `internal/guard`.
- Providers and transports never import each other: `TestAdapterImports`
  in `internal/guard`.
- Required source contracts: `contracts/config/schema.json` and `TestContractSuite`.
- Every contract directory is complete; valid samples pass and invalid
  ones fail where declared: `TestContractSuite` in `contracts`.
- Browser manifest vectors, registry conflicts, isolation and same-origin imports: `web/src/widgets/registry.test.ts`.
- Shared React instance and plugin hooks: `web/src/plugin-api/index.test.tsx`.
- Plugin directory separation and duplicate declarations: `TestSeparatePlugins` in `internal/app` and `TestPluginConflicts` in `internal/plugin`.
- Plugin public file allowlist, symlinks and CSP: `TestPluginFiles` in `internal/transport/httpapi`.
- Example plugin contracts, file acquisition and rendering: `TestPluginContractSuite` in `contracts`, `TestPluginFileSource` in `internal/app` and `web/src/plugins/demo.test.tsx`.
- Plugin manifest vectors and atomic registration: `TestManifestVectors` and `TestPluginRegistration` in `internal/plugin`.
- WebSub v1 signature bytes and clock skew: `TestSignatureVectors` in
  `internal/provider/websub` runs `contracts/websub/vectors.json`.
- WebSub attempt correlation and bounded reads: `TestVerificationAttempt` and `TestRequestDeadline` in `internal/provider/websub`.
- WebSub samples, grant range and deadline: `TestWebSubSamples`, `TestLeaseVectors` and `TestVerificationDeadline` in `internal/provider/websub`.
- WebSub push responses: `TestPushResponseVectors` in
  `internal/provider/websub` runs `vectors.json#/push_responses`.
- A hub grants the clamped lease: each hub implementation runs
  `vectors.json#/lease` in its own tests, outside this repository.
- Example samples pass their contracts: `TestExamplesPassContracts` in
  `contracts`.
- Fetcher selection: `TestFetchers` in `internal/app`.
- File sources refuse a canceled fetch and anything but a regular file: `TestCanceledFetch` in `internal/provider/file`.
- Public validation errors omit input: `TestMappedRejectionDoesNotQuoteData` in `internal/data`.
- Late mapping errors: `TestLateError` in `internal/mapping/jq`.
- Floor plan placement follows `contracts/layout/vectors.json`:
  `floorplan.test.ts` in `web/src/widgets`. ha-panel runs the same
  vectors.
- Mapping recipes pass their contracts: `TestRecipesPassContracts` in
  `contracts` runs each `examples/recipes/*/*.jq` and each example plugin recipe on its `input.json`. `TestPluginRecipe` in `internal/app` guards name resolution.
- Mappings are sandboxed (no environment, no `input`, a time limit, one
  output): `TestSandbox` in `internal/mapping/jq`.
- Generated kind types are current: `scripts/gen-kinds.mjs --check`, the
  first step of `npm run check`.
- No display strings in components, for JSX text: Biome rule
  `noJsxLiterals` in `web/biome.json` (unit symbols allowed); for the
  `title`, `alt`, `aria-label` and `placeholder` attributes:
  `text-attributes.test.ts` in `web/src`.
- Only the accept path writes the cache (`prepare`, then `acceptLocked`,
  reached from `Sink.Accept` and the pull fetcher): `TestCacheWriters` in
  `internal/guard`.
- No `http.DefaultClient` in program code: `TestNoDefaultClient` in
  `internal/guard`.
- `time.Sleep` in tests only inside a `synctest` bubble:
  `TestNoRealSleepInTests` in `internal/guard`.
- Repository language: `TestLanguage` in `internal/guard` fails on
  Chinese outside the files it allows (data about China, zh-CN catalogs,
  non-ASCII test data) and on a listed violation that no longer holds
  Chinese.
- Every name in the ownership table's "Use" column exists in the code:
  `TestOwnershipTable` in `internal/guard`.
- A page's widgets fit exactly when their cells fit its capacity:
  `TestPageFitVectors` in `internal/config` runs
  `testdata/page-fit/vectors.json`; the frontend placement runs it too.
- Every source's contract is a known kind: `TestValidateKinds` in
  `internal/config`. `Config.ValidateKinds` is separate from
  `Config.Validate` because plugin kinds exist only after `plugins_dir`,
  which `Validate` checks, is loaded; `app.prepare` calls both, so `check`
  refuses what startup refuses.
- Widgets declare a kind for each input: the `InputKinds` type in
  `web/src/widgets/types.ts` admits only generated kind ids, checked by
  the type check.

Each rule below gets its test with the first code it applies to; until then
it is kept by review.

| Rule | Planned guard | Why none yet |
| ---- | ------------- | ------------ |
| Only chart renderers import a chart library | import boundary test | no chart code yet |

Rules no test can see, kept by review:

- Display strings held in constants or passed through props: the guards
  above see JSX text and text attributes only.
- No network I/O, validation or mapping while the lock is held: a call
  graph property, not a source pattern.
- No deployment data in the repository: invented data is not detectable by
  pattern.
- No code written against prose: intent, not a pattern.
- Scope of action: what an agent changes outside the repositories is not
  visible to any test in them.
- Language beyond Chinese, and whether Chinese text is data about China:
  `TestLanguage` sees only Han characters and its file list.
- WebSub timing and lifecycle in `contracts/websub/rules.yaml` (verification
  window, renewal at 80%, no unsubscribe, a failed push never fails the
  producer): sequences across two programs, not one function's output.

## Known violations

A change that cannot keep a rule adds its line here; the change that fixes
it removes the line.

- None.
