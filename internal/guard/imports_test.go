package guard

import (
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

const module = "github.com/d0u9/homedash-glance/"

// importsOf returns the import paths of the non-test Go files under dir.
func importsOf(t *testing.T, dir string) map[string]string {
	t.Helper()
	out := map[string]string{} // import path -> file
	err := filepath.WalkDir(filepath.Join(repoRoot, dir), func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		f, err := parser.ParseFile(token.NewFileSet(), path, nil, parser.ImportsOnly)
		if err != nil {
			return err
		}
		for _, imp := range f.Imports {
			p, _ := strconv.Unquote(imp.Path.Value)
			out[p] = path
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// TestCoreImports: internal/data imports only the standard library and
// internal/jsonptr.
func TestCoreImports(t *testing.T) {
	for p, file := range importsOf(t, "internal/data") {
		std := !strings.Contains(strings.Split(p, "/")[0], ".")
		if !std && p != module+"internal/jsonptr" {
			t.Errorf("%s imports %s", file, p)
		}
	}
}

// TestAdapterImports: providers and transports never import each other.
func TestAdapterImports(t *testing.T) {
	pairs := map[string]string{"internal/provider": "internal/transport", "internal/transport": "internal/provider"}
	for dir, forbidden := range pairs {
		for p, file := range importsOf(t, dir) {
			if strings.HasPrefix(p, module+forbidden) {
				t.Errorf("%s imports %s", file, p)
			}
		}
	}
}
