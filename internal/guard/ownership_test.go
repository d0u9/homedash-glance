package guard

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// TestOwnershipTable: every name in the "Use" column of the AGENTS.md
// ownership table appears in the code, so a renamed or removed owner fails
// here instead of leaving the table pointing at nothing.
func TestOwnershipTable(t *testing.T) {
	agents, err := os.ReadFile(filepath.Join(repoRoot, "AGENTS.md"))
	if err != nil {
		t.Fatal(err)
	}
	_, table, _ := strings.Cut(string(agents), "## Ownership")
	table, _, _ = strings.Cut(table, "\n## ")
	code := codeText(t)
	names := regexp.MustCompile("`([^`]+)`")
	rows := 0
	for _, line := range strings.Split(table, "\n") {
		cells := strings.Split(line, "|")
		if len(cells) < 4 || strings.HasPrefix(strings.TrimSpace(cells[1]), "--") || strings.TrimSpace(cells[1]) == "To do" {
			continue
		}
		rows++
		for _, m := range names.FindAllStringSubmatch(cells[2], -1) {
			if !present(t, code, m[1]) {
				t.Errorf("ownership table names %q, which no source file contains", m[1])
			}
		}
	}
	if rows == 0 {
		t.Fatal("ownership table not found")
	}
}

// present reports whether name occurs in the code:
//   - internal/<dir>.Name: <dir> declares Name;
//   - Type.Method (or pkg.Type.Method): a method Method whose receiver
//     names Type;
//   - anything else (pkg.Func of the standard library, paths): literally.
func present(t *testing.T, code, name string) bool {
	qualifier, ident, ok := cutLast(name, ".")
	if !ok || strings.ContainsAny(ident, "/ ") {
		return strings.Contains(code, name)
	}
	q := regexp.QuoteMeta(ident)
	if strings.HasPrefix(qualifier, "internal/") {
		dir := filepath.Join(repoRoot, qualifier)
		if _, err := os.Stat(dir); err != nil {
			return false
		}
		return regexp.MustCompile(`(func( \([^)]*\))?|type) ` + q + `\b`).MatchString(goText(t, dir))
	}
	_, typ, _ := cutLast("."+qualifier, ".")
	if typ != "" && typ[0] >= 'A' && typ[0] <= 'Z' {
		return regexp.MustCompile(`func \([^)]*` + regexp.QuoteMeta(typ) + `\) ` + q + `\(`).MatchString(code)
	}
	return strings.Contains(code, name)
}

func cutLast(s, sep string) (string, string, bool) {
	i := strings.LastIndex(s, sep)
	if i < 0 {
		return s, "", false
	}
	return s[:i], s[i+len(sep):], true
}

// codeText is every Go and TypeScript source file of the repository,
// except this guard package.
func codeText(t *testing.T) string { return text(t, repoRoot, ".go", ".ts", ".tsx") }

// goText is the Go source directly under dir, tests excluded.
func goText(t *testing.T, dir string) string {
	files, _ := filepath.Glob(filepath.Join(dir, "*.go"))
	var b strings.Builder
	for _, f := range files {
		if !strings.HasSuffix(f, "_test.go") {
			data, err := os.ReadFile(f)
			if err != nil {
				t.Fatal(err)
			}
			b.Write(data)
		}
	}
	return b.String()
}

func text(t *testing.T, root string, exts ...string) string {
	var b strings.Builder
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		// The guard package names owners in its own comments; skip it.
		if d.IsDir() && (d.Name() == "node_modules" || d.Name() == "dist" || d.Name() == "guard" ||
			strings.HasPrefix(d.Name(), ".") && path != root) {
			return filepath.SkipDir
		}
		ext := filepath.Ext(path)
		if d.IsDir() || !slices.Contains(exts, ext) {
			return nil
		}
		data, err := os.ReadFile(path)
		b.Write(data)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return b.String()
}
