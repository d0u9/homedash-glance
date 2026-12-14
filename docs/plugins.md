# Local Plugins

Set `plugins_dir: ../plugins` in the configuration. Relative paths are resolved against the directory containing the configuration file. Each subdirectory represents a plugin. The plugin root directory and the publicly accessible `assets_dir` must be separate; neither may be nested within the other. Omit it when no plugins are used. After modifying a plugin, restart the service and refresh the page.

**Install only trusted plugins.** Modules execute with the same privileges as the host application code in the browser, without sandboxing. Plugins must only render data supplied by the host. Do not fetch data independently, write to caches, depend on other plugins, or bundle a separate copy of React. The server does not execute plugin code.

## Development and Build

Use [example-clock](../examples/plugins/example-clock/) as a reference. The directory name must match the `id` in `plugin.json`. Declare local widget names and kind directory names; they are prefixed with the plugin id in the configuration. In the example, the module's `clock` widget corresponds to `example-clock.clock` in the configuration, and its input kind uses the fully qualified name `example-clock.tick`.

Run `npm run plugin-api` in `web/`. Preserve the directory structure of `plugin-types/` and configure TypeScript to resolve `@homedash/plugin-api` to `plugin-types/plugin-api/index.d.ts`. Build the example using `npm run example-plugin`. The final entry point must be `index.js`, an ES module with a default export of `{ id, api_version, widgets }`. The host provides React, the JSX runtime, and the plugin API. Bundle all other dependencies at build time, place the resulting chunks in the plugin root directory, and import them using `./name.js` or `./name.mjs`. All `.js` and `.mjs` files in the plugin root directory, along with `locales/*.json`, are publicly accessible; other files are not exposed. Remote imports are blocked by the CSP directive `script-src 'self'`. Dashboard routes such as `/tv` serve the legacy page for old browsers, which loads no plugins: plugins need import maps. Use built-in widgets on those routes.

`defineWidget` creates a widget definition. Inputs use either built-in kinds or kinds declared by the plugin itself. When an input's kind is `null`, it can be bound to any value. `sizes` lists the supported widget sizes (`small`, `medium`, `large`, and `xlarge`; see `WidgetSize` in the common schema, `contracts/common/schema.json`) and must contain at least one size. If the configuration specifies an unsupported size, the host displays an error in the corresponding widget card. The widget receives its current size through `size`. `optional` lists inputs that do not require bindings (keys in `inputs`). When an optional input is not bound, it is not provided to the widget, and the host does not report an error. Locale files are stored at `locales/<locale>.json`, with both keys and values represented as strings. Widgets retrieve localized text from `text.plugins?.[id]`, preferring the client's locale and falling back to English for missing keys.

## Data and Diagnostics

Provide contracts and test samples in `kinds/<name>/`, using the same structure as built-in kinds. Use the fully qualified name for both the contract ID and the schema title, and mark the schema with `x-source-kind: true`. Samples undergo the host's standard validation and version checks. File sources read kind data directly, whereas network sources read envelopes.

Run `homedash-glance check -config examples/demo/config.yaml` to perform startup checks. Duplicate names cause startup to fail. Version mismatches or invalid plugin files affect only the corresponding plugin. Server-side diagnostic results are available at `/api/v1/status`, and the browser's plugin loading manifest is available at `/api/v1/plugins`. Browser-side import or rendering failures are displayed in the corresponding component's location.

The [contracts and rules](../contracts/plugin/) are the authoritative specification for the interface.

## Mapping Recipes

Place `<name>.jq` and a synthetic `input.json` in the plugin's `recipes/<name>/` directory. A network source can use the example recipe by specifying `mapping: example-clock/tick.jq`, without requiring `mappings_dir`. Recipes transform their input into a complete envelope and run within the existing jq sandbox. At load time, each recipe is executed using `input.json`. Its output must pass validation against both the envelope contract and the contract for the referenced kind; otherwise, the plugin is rejected. Recipes may produce only built-in kinds or kinds declared by the plugin itself. File sources continue to provide kind data directly. Plugin manifests, recipes, input files, and contract files are all excluded from the plugin HTTP allowlist.
