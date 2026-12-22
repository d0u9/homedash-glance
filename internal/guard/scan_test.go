package guard

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strings"
	"testing"
)

// goFile is one parsed Go file of the repository.
type goFile struct {
	path string
	test bool
	ast  *ast.File
	fset *token.FileSet
}

// goFiles parses every Go file under dir, tests included.
func goFiles(t *testing.T, dir string) []goFile {
	t.Helper()
	var out []goFile
	err := filepath.WalkDir(filepath.Join(repoRoot, dir), func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && d.Name() == "node_modules" {
			return filepath.SkipDir
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") {
			return nil
		}
		fset := token.NewFileSet()
		f, err := parser.ParseFile(fset, path, nil, 0)
		if err != nil {
			return err
		}
		out = append(out, goFile{path, strings.HasSuffix(path, "_test.go"), f, fset})
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// selector reports whether e is pkg.name.
func selector(e ast.Expr, pkg, name string) bool {
	s, ok := e.(*ast.SelectorExpr)
	if !ok {
		return false
	}
	id, ok := s.X.(*ast.Ident)
	return ok && id.Name == pkg && s.Sel.Name == name
}

// eachInFunc visits every node with the name of the function declaration
// that contains it.
func eachInFunc(f *ast.File, visit func(fn string, n ast.Node)) {
	for _, decl := range f.Decls {
		fd, ok := decl.(*ast.FuncDecl)
		if !ok {
			continue
		}
		ast.Inspect(fd, func(n ast.Node) bool {
			if n != nil {
				visit(fd.Name.Name, n)
			}
			return true
		})
	}
}

// TestNoDefaultClient: the program's outbound HTTP uses the shared client
// per Connection. Tests may call their own httptest servers.
func TestNoDefaultClient(t *testing.T) {
	for _, f := range goFiles(t, ".") {
		if f.test {
			continue
		}
		ast.Inspect(f.ast, func(n ast.Node) bool {
			if e, ok := n.(ast.Expr); ok && (selector(e, "http", "DefaultClient") ||
				selector(e, "http", "Get") || selector(e, "http", "Post") || selector(e, "http", "PostForm")) {
				t.Errorf("%s: uses http.DefaultClient", f.fset.Position(n.Pos()))
			}
			return true
		})
	}
}

// TestNoRealSleepInTests: time.Sleep in a test runs only inside a
// synctest bubble, where time is fake.
func TestNoRealSleepInTests(t *testing.T) {
	for _, f := range goFiles(t, ".") {
		if !f.test {
			continue
		}
		var walk func(n ast.Node, bubble bool)
		walk = func(n ast.Node, bubble bool) {
			ast.Inspect(n, func(c ast.Node) bool {
				call, ok := c.(*ast.CallExpr)
				if !ok {
					return true
				}
				if selector(call.Fun, "synctest", "Test") && c != n {
					walk(call, true)
					return false
				}
				if selector(call.Fun, "time", "Sleep") && !bubble {
					t.Errorf("%s: time.Sleep outside synctest", f.fset.Position(call.Pos()))
				}
				return true
			})
		}
		walk(f.ast, false)
	}
}

// stateMap names the map e is when it is x.states, the summary state, or
// x.payloads, the bodies a combined source keeps; else it is empty.
func stateMap(e ast.Expr) string {
	if s, ok := e.(*ast.SelectorExpr); ok && (s.Sel.Name == "states" || s.Sel.Name == "payloads") {
		return s.Sel.Name
	}
	return ""
}

// TestCacheWriters: only the accept path writes summary state.
// s.states is assigned, replaced, deleted from or cleared only by
// NewService and commitLocked; commitLocked
// is called only by acceptLocked, which Sink.Accept (through settle) and the
// pull fetcher both reach after prepare. A combined source's payloads are
// written only by its accept.
func TestCacheWriters(t *testing.T) {
	allowed := map[string]map[string]bool{
		"states":       {"NewService": true, "commitLocked": true},
		"commitLocked": {"acceptLocked": true},
		"acceptLocked": {"settle": true, "finish": true, "watch": true},
		"settle":       {"Accept": true, "accept": true},
		"payloads":     {"accept": true},
	}
	for _, f := range goFiles(t, "internal/data") {
		if f.test {
			continue
		}
		eachInFunc(f.ast, func(fn string, n ast.Node) {
			name := ""
			switch n := n.(type) {
			case *ast.AssignStmt:
				for _, l := range n.Lhs {
					if ix, ok := l.(*ast.IndexExpr); ok {
						l = ix.X
					}
					if m := stateMap(l); m != "" {
						name = m
					}
				}
			case *ast.CallExpr:
				if s, ok := n.Fun.(*ast.SelectorExpr); ok {
					name = s.Sel.Name
				}
				if id, ok := n.Fun.(*ast.Ident); ok && (id.Name == "delete" || id.Name == "clear") && len(n.Args) > 0 && stateMap(n.Args[0]) != "" {
					name = stateMap(n.Args[0])
				}
			}
			if who, ok := allowed[name]; ok && !who[fn] {
				t.Errorf("%s: %s writes or reaches the cache outside the accept path", f.fset.Position(n.Pos()), fn)
			}
		})
	}
}
