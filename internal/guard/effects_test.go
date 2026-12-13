package guard

import (
	"bytes"
	"go/ast"
	"go/printer"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// logOwner chooses the logging handler; cmdDir owns what a command prints.
const (
	logOwner = "internal/app/log.go"
	cmdDir   = "cmd/homedash-glance"
)

// programFiles are the Go files of the program, by path from the root.
func programFiles(t *testing.T) map[string]goFile {
	out := map[string]goFile{}
	for _, f := range goFiles(t, ".") {
		if rel, _ := filepath.Rel(repoRoot, f.path); !f.test {
			out[filepath.ToSlash(rel)] = f
		}
	}
	return out
}

// packages are the import paths of f by the name f uses for them.
func packages(f goFile) map[string]string {
	out := map[string]string{}
	for _, imp := range f.ast.Imports {
		p := strings.Trim(imp.Path.Value, `"`)
		name := p[strings.LastIndex(p, "/")+1:]
		if imp.Name != nil {
			name = imp.Name.Name
		}
		out[name] = p
	}
	return out
}

// uses reports every pkg.Name in f that match accepts. pkg is the import
// path, whatever name the file gives it, or "" for a method or field.
func uses(f goFile, match func(pkg, name string) bool, report func(pos ast.Node, name string)) {
	byName := packages(f)
	ast.Inspect(f.ast, func(n ast.Node) bool {
		if s, ok := n.(*ast.SelectorExpr); ok {
			pkg := ""
			if id, ok := s.X.(*ast.Ident); ok {
				pkg = byName[id.Name]
			}
			if match(pkg, s.Sel.Name) {
				report(n, pkg+"."+s.Sel.Name)
			}
		}
		return true
	})
}

// TestLogging: only log.go builds a handler, nothing uses slog's global
// logger, and only the command writes to standard output or error.
func TestLogging(t *testing.T) {
	handler := regexp.MustCompile(`^New(Text|JSON)Handler$`)
	global := regexp.MustCompile(`^(Default|SetDefault|SetLogLoggerLevel|With|Log|LogAttrs|(Debug|Info|Warn|Error)(Context)?)$`)
	stream := regexp.MustCompile(`^(os\.(Stdout|Stderr)|fmt\.Print(f|ln)?)$`)
	for path, f := range programFiles(t) {
		for name, p := range packages(f) {
			if p == "log" || name == "." {
				t.Errorf("%s imports %s as %s", path, p, name)
			}
		}
		uses(f, func(pkg, name string) bool {
			switch {
			case pkg == "log/slog":
				return global.MatchString(name) || handler.MatchString(name) && path != logOwner
			case stream.MatchString(pkg + "." + name):
				return filepath.Dir(path) != cmdDir && (path != "internal/app/app.go" || name != "Stderr")
			}
			return false
		}, func(n ast.Node, name string) { t.Errorf("%s: uses %s", f.fset.Position(n.Pos()), name) })
		ast.Inspect(f.ast, func(n ast.Node) bool {
			if c, ok := n.(*ast.CallExpr); ok {
				if id, ok := c.Fun.(*ast.Ident); ok && (id.Name == "print" || id.Name == "println") {
					t.Errorf("%s: uses %s", f.fset.Position(n.Pos()), id.Name)
				}
			}
			return true
		})
	}
}

// osDirs are the directories whose program files import os. Only they can
// hold an *os.Root or *os.File, whose methods write too.
func osDirs(files map[string]goFile) map[string]bool {
	out := map[string]bool{}
	for path, f := range files {
		for _, p := range packages(f) {
			if p == "os" {
				out[filepath.Dir(path)] = true
			}
		}
	}
	return out
}

// TestSideEffects: the program writes, moves and deletes no file and starts
// no process, embeds only the contracts and the frontend, and holds no
// absolute path of a host.
func TestSideEffects(t *testing.T) {
	write := regexp.MustCompile(`^(WriteFile|Create|CreateTemp|OpenFile|Rename|Remove|RemoveAll|Mkdir|MkdirAll|MkdirTemp|Link|Symlink|Truncate|Chmod|Chown|Chtimes|CopyFS|StartProcess)$`)
	hostPath := regexp.MustCompile("^[\"`]/(etc|var|usr|home|Users|tmp|opt|root|mnt|srv)(/|[\"`])")
	embeds := []string{"contracts/contracts.go", "web/embed.go"}
	files := programFiles(t)
	withOS := osDirs(files)
	for path, f := range files {
		for _, p := range packages(f) {
			if p == "os/exec" || p == "io/ioutil" || p == "syscall" && filepath.Dir(path) != cmdDir ||
				p == "embed" && !slices.Contains(embeds, path) {
				t.Errorf("%s imports %s", path, p)
			}
		}
		uses(f, func(pkg, name string) bool {
			return (pkg == "os" || pkg == "" && withOS[filepath.Dir(path)]) && write.MatchString(name)
		},
			func(n ast.Node, name string) { t.Errorf("%s: uses %s", f.fset.Position(n.Pos()), name) })
		ast.Inspect(f.ast, func(n ast.Node) bool {
			if l, ok := n.(*ast.BasicLit); ok && hostPath.MatchString(l.Value) {
				t.Errorf("%s: absolute path %s", f.fset.Position(n.Pos()), l.Value)
			}
			return true
		})
	}
}

// TestDuplicates: no two modules hold the same function body of more than
// two statements or the same struct of more than one field.
func TestDuplicates(t *testing.T) {
	seen := map[string]string{} // text: directory
	for path, f := range programFiles(t) {
		dir := filepath.Dir(path)
		note := func(n ast.Node, what string) {
			var b bytes.Buffer
			if err := printer.Fprint(&b, f.fset, n); err != nil {
				t.Fatal(err)
			}
			text := strings.Join(strings.Fields(b.String()), " ")
			if other, ok := seen[text]; ok && other != dir {
				t.Errorf("%s: the same %s as in %s", f.fset.Position(n.Pos()), what, other)
			}
			seen[text] = dir
		}
		ast.Inspect(f.ast, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.FuncDecl:
				if n.Body != nil && len(n.Body.List) > 2 {
					note(n.Body, "function body")
				}
			case *ast.StructType:
				if len(n.Fields.List) > 1 {
					note(n, "struct")
				}
			}
			return true
		})
	}
}
