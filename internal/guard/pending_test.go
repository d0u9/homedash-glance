package guard

// The lists below hold what AGENTS.md and docs/guards.md name before it is
// built. They may only shrink: an entry that exists fails its guard.

// pendingModules are modules of the backend module table.
var pendingModules = []string{
	"internal/jsonptr",
	"internal/mapping/jq",
	"internal/plugin",
	"internal/provider/file",
	"internal/regular",
}

// pendingImports are imports of that table, by module.
var pendingImports = map[string][]string{
	"cmd/homedash-glance":        {"contracts"},
	"internal/app":               {"internal/mapping/jq", "internal/plugin", "internal/provider/file", "internal/regular"},
	"internal/config":            {"internal/jsonptr"},
	"internal/transport/httpapi": {"internal/plugin", "internal/regular"},
}

// pendingGuards are tests and files docs/guards.md names.
var pendingGuards = []string{
	"TestCombineDropsWhatIsNotAccepted",
	"TestCombineKeepsBodies",
	"TestDetailMapping",
	"TestDetailRejects",
	"TestDetails",
	"TestErrorsDoNotQuoteInput",
	"TestExamplesPassContracts",
	"TestExport",
	"TestJoinedVersionVectors",
	"TestManifestVectors",
	"TestMappedRejectionDoesNotQuoteData",
	"TestPageFitVectors",
	"TestPluginConflicts",
	"TestPluginContractSuite",
	"TestPluginFiles",
	"TestPluginRegistration",
	"TestRecipesPassContracts",
	"TestRejectionLoggedOnce",
	"TestSandbox",
	"TestSeparatePlugins",
	"TestValidateKinds",
	"WidgetHost.test.tsx",
	"boundaries.test.ts",
	"contracts/layout/vectors.json",
	"contracts/topics",
	"floorplan.test.ts",
	"indicators.test.ts",
	"internal/mapping/jq",
	"internal/plugin",
	"registry.test.ts",
	"testdata/indicators/vectors.json",
	"testdata/page-fit/vectors.json",
	"testdata/weekly/vectors.json",
	"text-attributes.test.ts",
	"web/biome.json",
	"web/src",
	"web/src/market",
	"web/src/plugin-api/index.test.tsx",
	"web/src/views",
	"web/src/widgets",
	"web/src/widgets/types.ts",
	"weekly.test.ts",
}

// pendingOwners are names of the ownership table's "Use" column.
var pendingOwners = []string{
	"/files/",
	"Chart",
	"ChartSpec",
	"Config.Public",
	"Details.Get",
	"Inputs",
	"Mapping.RecipeOwner",
	"RangeSwitch",
	"Segmented",
	"Switch",
	"changePct",
	"contracts.WidgetSizes",
	"data.Envelope",
	"formatChange",
	"formatPrice",
	"impulse",
	"internal/plugin.Load",
	"internal/regular.Tree",
	"invert",
	"macd",
	"plugin.Catalog.Recipe",
	"rangeCloses",
	"ranges",
	"trading",
	"usePhone",
	"useReading",
	"viewsFor",
	"weeklyBars",
	"withToday",
}
