package guard

import (
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"unicode"
)

// chineseAllowed are the files that may hold Chinese: data about China,
// the zh-CN locale catalogs, and test data whose point is non-ASCII text.
// A directory entry ends in "/". Add a file here only when the language
// rule in AGENTS.md allows it.
var chineseAllowed = []string{
	"contracts/calendar/",                               // lunar dates, solar terms, Chinese holidays
	"examples/demo/samples/calendar.json",               // the same, for the demo
	"examples/demo/samples/months/",                     // the demo's calendar months detail
	"web/src/kinds/calendar.ts",                         // generated from the calendar schema
	"web/src/i18n/lunar.ts",                             // the names of lunar months and days
	"web/src/i18n/lunar.test.ts",                        // the same
	"web/src/widgets/calendar.test.ts",                  // lunar and holiday cases
	"web/src/i18n/zh-CN.ts",                             // the zh-CN catalog
	"web/src/i18n/catalog.test.ts",                      // locale selection
	"web/src/widgets/registry.test.ts",                  // plugin locale merging
	"examples/plugins/example-clock/locales/zh-CN.json", // a plugin's zh-CN catalog
	"contracts/websub/vectors.json",                     // signing a multi-byte body
}

// chineseViolations predate the language rule and are listed under Known
// violations in AGENTS.md. The list may only shrink.
var chineseViolations = []string{}

// generated are build output and installed packages, not written here.
var generated = []string{"node_modules", "dist", "bin", "plugin-types"}

// textExts are the files the language rule reads; binaries and images are not text.
var textExts = []string{".go", ".ts", ".tsx", ".js", ".mjs", ".json", ".yaml", ".yml", ".md", ".css", ".html", ".jq", ".svg"}

func chineseAllowedFor(rel string) bool {
	return slices.ContainsFunc(chineseAllowed, func(a string) bool {
		return rel == a || strings.HasSuffix(a, "/") && strings.HasPrefix(rel, a)
	})
}

// TestLanguage: the repository is English except where AGENTS.md allows
// Chinese. Listed violations must still hold Chinese, so the list shrinks
// as they are fixed.
func TestLanguage(t *testing.T) {
	found := map[string]bool{}
	err := filepath.WalkDir(repoRoot, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && path != repoRoot &&
			(slices.Contains(generated, d.Name()) || strings.HasPrefix(d.Name(), ".")) {
			return filepath.SkipDir
		}
		if d.IsDir() || !slices.Contains(textExts, filepath.Ext(path)) {
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if strings.ContainsFunc(string(data), func(r rune) bool { return unicode.Is(unicode.Han, r) }) {
			rel, _ := filepath.Rel(repoRoot, path)
			found[filepath.ToSlash(rel)] = true
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for rel := range found {
		if !chineseAllowedFor(rel) && !slices.Contains(chineseViolations, rel) {
			t.Errorf("%s: Chinese text outside the files AGENTS.md allows", rel)
		}
	}
	for _, rel := range chineseViolations {
		if !found[rel] {
			t.Errorf("%s: no Chinese left; remove it from chineseViolations and Known violations", rel)
		}
	}
}
