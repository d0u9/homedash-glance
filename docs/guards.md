# Guards

Which test enforces which rule of [AGENTS.md](../AGENTS.md). Tests of ordinary
behaviour are not listed: section 17 of the [architecture](architecture.md) maps
the scenarios to theirs.

## Guards

In `internal/guard`; every test there is named here, and every name here exists
(`TestGuardNames`):

| Guard | Rule |
| --- | --- |
| `TestModules` | The backend module table |
| `TestCoreImports` | `internal/data` imports only the standard library |
| `TestLogging` | Who builds the log handler and who writes output |
| `TestSideEffects` | No file writes, processes, host paths or further embedded files |
| `TestDuplicates` | No function body or struct twice in different Go modules |
| `TestCacheWriters` | Only the accept path writes the cache and keeps the bodies of a combined source |
| `TestNoDefaultClient` | No `http.DefaultClient` in program code |
| `TestNoRealSleepInTests` | `time.Sleep` in tests only inside a `synctest` bubble |
| `TestOwnershipTable` | Every name in the ownership table's "Use" column exists in the code |
| `TestFunctionLength` | 60 lines; never raise the limit |
| `TestLanguage` | Chinese only in the files it allows: data about China, the `zh-CN` catalog, non-ASCII test data |

Contracts, kinds and mappings:

| Guard | Rule |
| --- | --- |
| `TestContractSuite` in `contracts` | Every contract directory is complete; valid samples pass and invalid ones fail where declared |
| `TestExport` in `contracts` | The exported archive holds every contract file |
| `TestExamplesPassContracts`, `TestRecipesPassContracts`, `TestPluginContractSuite` in `contracts` | Examples, mapping recipes and example plugins pass their contracts |
| `TestValidateKinds`, `TestDetails` in `internal/config` | Every source's contract is a known kind; a contract has at most one detail for each source, and one for the rest |
| `scripts/gen-kinds.mjs --check`, first in `npm run check` | The generated kind types are current |
| The `InputKinds` type in `web/src/widgets/types.ts` | A widget's input declares a generated kind id |
| `WidgetHost.test.tsx` in `web/src/widgets` | A binding needs the declared kind and its untransformed root |
| `registry.test.ts` in `web/src/widgets` | The registry is the only list: types are unique, bad names are reported |
| `TestSandbox` in `internal/mapping/jq` | Mappings have no environment, no `input`, a time limit and one output |
| `TestManifestVectors`, `TestPluginRegistration`, `TestPluginConflicts` in `internal/plugin`; `TestSeparatePlugins` in `internal/app` | The plugin contract, atomic registration, no duplicate declaration, separate directories |
| `TestPluginFiles` in `internal/transport/httpapi`; `web/src/plugin-api/index.test.tsx` | Only declared plugin files are served, from this origin; plugins share the host's React |

Shared vectors, run by both languages or by both programs:

| Vectors | Tests |
| --- | --- |
| `testdata/page-fit/vectors.json` | `TestPageFitVectors` in `internal/config`; the frontend's placement |
| `contracts/websub/vectors.json` | `TestSignatureVectors`, `TestLeaseVectors`, `TestPushResponseVectors` in `internal/provider/websub`; a hub runs its `#/lease` in its own repository |
| `contracts/topics` | `TestCombineKeepsBodies`, `TestJoinedVersionVectors` in `internal/data` |
| `contracts/config/vectors.json` | `markets.test.ts` in `web/src/widgets`; the site `markets.url` names |
| `contracts/layout/vectors.json` | `floorplan.test.ts` in `web/src/widgets`; the layout's producer |

Data and logs:

| Guard | Rule |
| --- | --- |
| `TestDetailRejects`, `TestDetailMapping` in `internal/data` | Detail responses pass the checks of the accept path |
| `TestCombineDropsWhatIsNotAccepted` in `internal/data` | A topic's body that is rejected or older is never kept |
| `TestLogger` in `internal/app` | Log level and format come from the configuration |
| `TestLogsChangesOnly`, `TestRejectionLoggedOnce` in `internal/data` | A source is logged when its state changes, not per retry |
| `TestMappedRejectionDoesNotQuoteData`, `TestDecodeErrorDoesNotQuoteData` in `internal/data`; `TestErrorsDoNotQuoteInput` in `internal/mapping/jq`; `TestViolationsDoNotQuoteValues` in `contracts` | Errors omit the input they reject |

Frontend:

| Guard | Rule |
| --- | --- |
| `boundaries.test.ts` in `web/src` | React is the only package imported, so no chart library; `market/` keeps to its imports; the owners of `console`, storage and network; an effect has a body in braces, so that React is given no browser's return value to call |
| `names.test.tsx`, `servers.test.tsx` in `web/src/widgets` | Names in data and cards' titles are shown through the deployment's table, in each view these tests render; solar terms and festivals never are |
| `page.test.tsx` in `web/src/app` | The language and the table reach the page from the configuration, this browser's choice and the browser |
| `style.test.ts` in `web/src/app` | Colours, the six sizes of type, corners and the length of a movement are named once, in `:root` of `app.css`, for the inline styles of components too; `--fs-lead` and `--fs-fine` are used only by the rules its `exempt` list names; no movement goes on for ever |
| Biome `noExcessiveLinesPerFunction` in `web/biome.json` | 60 lines |
| Biome `noJsxLiterals`; `text-attributes.test.ts` in `web/src` | No display strings in JSX text (unit symbols allowed), nor in `title`, `alt`, `aria-label` and `placeholder` |

## Kept by review

- That a new view of a name asks `nameOf`: the tests see the views they render.
- Display strings held in constants or passed through props: the guards see JSX
  text and text attributes only.
- Colour is never the only sign of something: a matter of what is seen, not of a pattern.
- What happens while a lock is held, and the order in which locks are taken:
  properties of calls, not source patterns.
- That `internal/data` imports no HTTP from the standard library.
- No code written against prose; log levels, field names and what a record may
  hold: meaning, not a pattern.
- No deployment data, private data or program's name in the repository, output or
  commits: only a person knows which values are real.
- Language beyond Chinese, and whether Chinese text is data about China:
  `TestLanguage` sees only Han characters and its file list.
- A producer is shared, and scope of action: they concern what happens outside
  this repository.
- WebSub timing and lifecycle in `contracts/websub/rules.yaml` (verification
  window, renewal at 80%, no unsubscribe, a failed push never fails the producer):
  sequences across two programs, not one function's output.
