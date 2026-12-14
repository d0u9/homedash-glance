package contracts

import (
	"encoding/json"
	"errors"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/d0u9/homedash-glance/internal/mapping/jq"
)

// TestContractSuite is the contract guard (AGENTS.md, Guards): every
// contract directory is complete, valid samples pass and invalid samples
// fail where contract.yaml says.
func TestContractSuite(t *testing.T) {
	contractSuite(t, Files, "homedash")
}

func TestPluginContractSuite(t *testing.T) {
	dirs, err := filepath.Glob("../examples/plugins/*/kinds")
	if err != nil || len(dirs) == 0 {
		t.Fatal("missing plugin kinds")
	}
	for _, d := range dirs {
		contractSuite(t, os.DirFS(d), filepath.Base(filepath.Dir(d)))
	}
}

func contractSuite(t *testing.T, tree fs.FS, owner string) {
	all, err := Load(tree)
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]bool{}
	for _, c := range all {
		t.Run(c.Dir, func(t *testing.T) {
			checkIdentity(t, c, ids, owner)
			valid := samples(t, tree, c.Dir+"/valid")
			invalid := samples(t, tree, c.Dir+"/invalid")
			if c.Spec.Kind == "types" {
				if len(valid)+len(invalid) > 0 {
					t.Error("a types contract has no samples")
				}
				return
			}
			if len(valid) == 0 || len(invalid) == 0 {
				t.Error("a message contract needs valid and invalid samples")
			}
			for _, f := range valid {
				checkValid(t, tree, c, f)
			}
			checkInvalid(t, tree, c, invalid)
		})
	}
}

func checkIdentity(t *testing.T, c Contract, ids map[string]bool, owner string) {
	t.Helper()
	if want := owner + "." + c.Dir; c.Spec.ID != want {
		t.Errorf("id %q, want %q", c.Spec.ID, want)
	}
	if ids[c.Spec.ID] {
		t.Errorf("id %q is used twice", c.Spec.ID)
	}
	ids[c.Spec.ID] = true
	if c.Spec.Version < 1 || !slices.Contains([]string{"message", "types"}, c.Spec.Kind) {
		t.Errorf("version %d, kind %q", c.Spec.Version, c.Spec.Kind)
	}
	for _, f := range []string{c.Spec.Owner, c.Spec.Producer, c.Spec.Consumer, c.Spec.Schema} {
		if f == "" {
			t.Error("owner, producer, consumer and schema are required")
		}
	}
}

func samples(t *testing.T, tree fs.FS, dir string) []string {
	t.Helper()
	names, err := fs.Glob(tree, dir+"/*.json")
	if err != nil {
		t.Fatal(err)
	}
	return names
}

func checkValid(t *testing.T, tree fs.FS, c Contract, name string) {
	t.Helper()
	vs, err := c.Check(read(t, tree, name))
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range vs {
		t.Errorf("%s: %s: %s", path.Base(name), v.At, firstLine(v.Message))
	}
}

func checkInvalid(t *testing.T, tree fs.FS, c Contract, files []string) {
	t.Helper()
	for _, name := range files {
		base := path.Base(name)
		want, listed := c.Spec.Invalid[base]
		if !listed {
			t.Errorf("%s is not listed under invalid", base)
			continue
		}
		vs, err := c.Check(read(t, tree, name))
		if err != nil {
			t.Fatal(err)
		}
		if !slices.ContainsFunc(vs, func(v Violation) bool { return v.At == want }) {
			t.Errorf("%s: want a violation at %q, got %v", base, want, vs)
		}
	}
	for base := range c.Spec.Invalid {
		if !slices.Contains(files, c.Dir+"/invalid/"+base) {
			t.Errorf("invalid lists %s, which does not exist", base)
		}
	}
}

func read(t *testing.T, tree fs.FS, name string) []byte {
	t.Helper()
	b, err := fs.ReadFile(tree, name)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func firstLine(s string) string {
	first, _, _ := strings.Cut(s, "\n")
	return first
}

func TestRegistry(t *testing.T) {
	r, err := NewRegistry(Files)
	if err != nil {
		t.Fatal(err)
	}
	if v, ok := r.Version("homedash.sensor"); !ok || v != 1 {
		t.Errorf("sensor version %d, %v", v, ok)
	}
	if _, ok := r.Version("homedash.envelope"); ok {
		t.Error("an envelope cannot be bound as a source kind")
	}
	if _, ok := r.Version("homedash.common"); ok {
		t.Error("a types contract has no message version")
	}
	if err := r.Validate("homedash.sensor", []byte(`{"groups":[],"items":[]}`)); err != nil {
		t.Errorf("valid data: %v", err)
	}
	err = r.Validate("homedash.sensor", []byte(`{"groups":[]}`))
	if err == nil || !strings.Contains(err.Error(), "items") {
		t.Errorf("missing items: %v", err)
	}
	if r.Validate("example.none", []byte(`{}`)) == nil {
		t.Error("unknown contract accepted")
	}
}

// TestExamplesPassContracts checks every sample under examples/*/samples:
// the envelope, then its data against the kind it names.
func TestExamplesPassContracts(t *testing.T) {
	r, err := NewRegistry(Files)
	if err != nil {
		t.Fatal(err)
	}
	files, _ := filepath.Glob("../examples/*/samples/*.json")
	if len(files) == 0 {
		t.Fatal("no example samples found")
	}
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		checkSample(t, r, f, b)
	}
}

// TestRecipesPassContracts runs every mapping recipe on its input and
// checks the result as a native sample.
func TestRecipesPassContracts(t *testing.T) {
	r, err := NewRegistry(Files)
	if err != nil {
		t.Fatal(err)
	}
	recipes, _ := filepath.Glob("../examples/recipes/*/*.jq")
	if len(recipes) == 0 {
		t.Fatal("no recipes found")
	}
	pluginDirs, _ := filepath.Glob("../examples/plugins/*/kinds")
	for _, dir := range pluginDirs {
		pluginKinds, err := NewRegistry(os.DirFS(dir))
		if err != nil {
			t.Fatal(err)
		}
		maps.Copy(r, pluginKinds)
	}
	pluginRecipes, _ := filepath.Glob("../examples/plugins/*/recipes/*/*.jq")
	if len(pluginRecipes) == 0 {
		t.Fatal("no example plugin recipes")
	}
	for _, f := range append(recipes, pluginRecipes...) {
		src, err1 := os.ReadFile(f)
		in, err2 := os.ReadFile(filepath.Join(filepath.Dir(f), "input.json"))
		if err := errors.Join(err1, err2); err != nil {
			t.Fatal(err)
		}
		m, err := jq.Compile(f, string(src))
		if err != nil {
			t.Fatal(err)
		}
		out, err := m.Map(in)
		if err != nil {
			t.Errorf("%s: %v", f, err)
			continue
		}
		checkSample(t, r, f, out)
	}
}

// checkSample validates an envelope and its data against the kind it names.
func checkSample(t *testing.T, r Registry, name string, b []byte) {
	t.Helper()
	if err := r.Validate("homedash.envelope", b); err != nil {
		t.Errorf("%s: %v", name, err)
		return
	}
	var env struct {
		Contract string          `json:"contract"`
		Data     json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(b, &env); err != nil {
		t.Fatal(err)
	}
	if err := r.Validate(env.Contract, env.Data); err != nil {
		t.Errorf("%s: %v", name, err)
	}
}

// TestViolationsDoNotQuoteValues: a violation reaches the log, so it holds no
// value of the document.
func TestViolationsDoNotQuoteValues(t *testing.T) {
	all, err := Load(Files)
	if err != nil {
		t.Fatal(err)
	}
	const private = "Private Value"
	for _, c := range all {
		if c.Dir != "sensor" {
			continue
		}
		for _, doc := range []string{
			`{"groups":[{"id":"` + private + `","name":"n"}],"items":[]}`,
			`{"groups":"` + private + `","items":[]}`,
		} {
			vs, err := c.Check([]byte(doc))
			if err != nil || len(vs) == 0 {
				t.Fatalf("%s: %v, %v", doc, vs, err)
			}
			for _, v := range vs {
				if strings.Contains(v.Message, private) {
					t.Errorf("violation quotes the value: %s", v.Message)
				}
			}
		}
	}
}
