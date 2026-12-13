package guard

import (
	"strings"
	"testing"
)

const module = "github.com/d0u9/homedash-glance/"

// TestCoreImports: internal/data imports only the standard library.
func TestCoreImports(t *testing.T) {
	for _, f := range goFiles(t, "internal/data") {
		for _, imp := range f.ast.Imports {
			if p := strings.Trim(imp.Path.Value, `"`); !f.test && strings.Contains(strings.Split(p, "/")[0], ".") {
				t.Errorf("%s imports %s", f.path, p)
			}
		}
	}
}
