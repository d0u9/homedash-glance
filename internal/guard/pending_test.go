package guard

// The lists below hold what AGENTS.md and docs/guards.md name before it is
// built. They may only shrink: an entry that exists fails its guard.

// pendingModules are modules of the backend module table.
var pendingModules = []string{}

// pendingImports are imports of that table, by module.
var pendingImports = map[string][]string{
	"cmd/homedash-glance": {"contracts"},
}

// pendingGuards are tests and files docs/guards.md names.
var pendingGuards = []string{
	"TestCombineDropsWhatIsNotAccepted",
	"TestCombineKeepsBodies",
	"TestDetailMapping",
	"TestExport",
	"TestJoinedVersionVectors",
	"TestRejectionLoggedOnce",
	"contracts/topics",
}

// pendingOwners are names of the ownership table's "Use" column.
var pendingOwners = []string{
	"Inputs",
	"Mapping.RecipeOwner",
	"usePhone",
	"useReading",
}
