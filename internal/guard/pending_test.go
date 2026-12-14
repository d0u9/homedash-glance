package guard

// The lists below hold what AGENTS.md and docs/guards.md name before it is
// built. They may only shrink: an entry that exists fails its guard.

// pendingModules are modules of the backend module table.
var pendingModules = []string{}

// pendingImports are imports of that table, by module.
var pendingImports = map[string][]string{
	"cmd/homedash-glance":        {"contracts"},
	"internal/plugin":            {"internal/mapping/jq"},
	"internal/transport/httpapi": {"internal/regular"},
}

// pendingGuards are tests and files docs/guards.md names.
var pendingGuards = []string{
	"TestCombineDropsWhatIsNotAccepted",
	"TestCombineKeepsBodies",
	"TestDetailMapping",
	"TestDetailRejects",
	"TestDetails",
	"TestExport",
	"TestJoinedVersionVectors",
	"TestPageFitVectors",
	"TestPluginConflicts",
	"TestPluginContractSuite",
	"TestPluginFiles",
	"TestRejectionLoggedOnce",
	"TestSeparatePlugins",
	"TestValidateKinds",
	"contracts/topics",
	"indicators.test.ts",
	"testdata/indicators/vectors.json",
	"testdata/page-fit/vectors.json",
	"testdata/weekly/vectors.json",
	"web/src/plugin-api/index.test.tsx",
	"web/src/views",
	"weekly.test.ts",
}

// pendingOwners are names of the ownership table's "Use" column.
var pendingOwners = []string{
	"Chart",
	"ChartSpec",
	"Details.Get",
	"Inputs",
	"Mapping.RecipeOwner",
	"RangeSwitch",
	"Segmented",
	"Switch",
	"contracts.WidgetSizes",
	"impulse",
	"invert",
	"macd",
	"plugin.Catalog.Recipe",
	"rangeCloses",
	"usePhone",
	"useReading",
	"viewsFor",
	"weeklyBars",
	"withToday",
}
