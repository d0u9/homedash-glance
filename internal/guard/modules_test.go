package guard

import (
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

var quoted = regexp.MustCompile("`([^`]+)`")

// rulesFile holds the rules, guardsFile the tests that enforce them.
const (
	rulesFile  = "AGENTS.md"
	guardsFile = "docs/guards.md"
)

// section is the text of a file from a heading to the next "## ".
func section(t *testing.T, file, heading string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(repoRoot, file))
	if err != nil {
		t.Fatal(err)
	}
	_, text, ok := strings.Cut(string(data), "\n"+heading+"\n")
	if !ok {
		t.Fatalf("%s has no %q", file, heading)
	}
	text, _, _ = strings.Cut(text, "\n## ")
	return text
}

// moduleOf is the module of the table that holds dir, or "".
func moduleOf(table map[string][]string, dir string) string {
	best := ""
	for m := range table {
		if (dir == m || strings.HasPrefix(dir, m+"/")) && len(m) > len(best) {
			best = m
		}
	}
	return best
}

// TestModules: every Go module is in the backend module table of AGENTS.md
// and imports exactly the modules its row names.
func TestModules(t *testing.T) {
	table := map[string][]string{}
	for line := range strings.Lines(section(t, rulesFile, "## Backend modules — mandatory")) {
		cells := strings.Split(line, "|")
		if name := quoted.FindStringSubmatch(line); len(cells) == 5 && name != nil {
			table[name[1]] = nil // a module that imports none is still in the table
			for _, m := range quoted.FindAllStringSubmatch(cells[3], -1) {
				table[name[1]] = append(table[name[1]], m[1])
			}
			slices.Sort(table[name[1]])
		}
	}
	got := map[string][]string{}
	for _, f := range goFiles(t, ".") {
		dir, _ := filepath.Rel(repoRoot, filepath.Dir(f.path))
		if f.test || dir == "internal/guard" {
			continue
		}
		m := moduleOf(table, dir)
		if m == "" {
			t.Errorf("%s is in no module of the table", f.path)
			continue
		}
		if _, ok := got[m]; !ok {
			got[m] = nil
		}
		for _, imp := range f.ast.Imports {
			p, own := strings.CutPrefix(strings.Trim(imp.Path.Value, `"`), module)
			if dep := moduleOf(table, p); own && dep != m && !slices.Contains(got[m], dep) {
				got[m] = append(got[m], dep)
			}
		}
	}
	for m, want := range table {
		deps, ok := got[m]
		slices.Sort(deps)
		if slices.Contains(pendingModules, m) {
			if ok {
				t.Errorf("%s exists; remove it from pendingModules", m)
			}
			continue
		}
		for _, dep := range pendingImports[m] {
			if slices.Contains(deps, dep) {
				t.Errorf("%s imports %s; remove it from pendingImports", m, dep)
			}
		}
		want = slices.DeleteFunc(slices.Clone(want), func(d string) bool { return slices.Contains(pendingImports[m], d) })
		if !ok {
			t.Errorf("%s: the table names a module without Go files", m)
		} else if !slices.Equal(deps, want) {
			t.Errorf("%s imports %v, the table says %v", m, deps, want)
		}
	}
}

// TestGuardNames: every test, file and directory the Guards section names
// exists, and every test of this package is named there.
func TestGuardNames(t *testing.T) {
	tests, webTests := map[string]bool{}, webTestFiles(t)
	agents := section(t, guardsFile, "## Guards")
	decl := regexp.MustCompile(`(?m)^func (Test\w+)\(`)
	for _, f := range goFiles(t, ".") {
		if !f.test {
			continue
		}
		src, err := os.ReadFile(f.path)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range decl.FindAllStringSubmatch(string(src), -1) {
			tests[m[1]] = true
			if filepath.Base(filepath.Dir(f.path)) == "guard" && !strings.Contains(agents, "`"+m[1]+"`") {
				t.Errorf("%s does not name the guard %s", guardsFile, m[1])
			}
		}
	}
	for _, m := range quoted.FindAllStringSubmatch(agents, -1) {
		name, _, _ := strings.Cut(strings.ReplaceAll(m[1], "\n  ", ""), "#")
		_, err := os.Stat(filepath.Join(repoRoot, name))
		missing := false
		switch {
		case regexp.MustCompile(`^Test[A-Z]\w*$`).MatchString(name):
			missing = !tests[name]
		case regexp.MustCompile(`^[\w-]+\.test\.tsx?$`).MatchString(name):
			missing = !webTests[name]
		case regexp.MustCompile(`^(internal|web|contracts|testdata|examples)/[\w./-]+$`).MatchString(name):
			missing = err != nil
		}
		if slices.Contains(pendingGuards, m[1]) {
			if !missing {
				t.Errorf("%q exists; remove it from pendingGuards", m[1])
			}
			continue
		}
		if missing {
			t.Errorf("%s names %q, which does not exist", guardsFile, name)
		}
	}
}

func webTestFiles(t *testing.T) map[string]bool {
	t.Helper()
	out := map[string]bool{}
	err := filepath.WalkDir(filepath.Join(repoRoot, "web/src"), func(path string, d os.DirEntry, err error) error {
		if os.IsNotExist(err) && d == nil {
			return nil // the frontend does not exist yet
		}
		out[filepath.Base(path)] = true
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}
