package contracts

import (
	"archive/tar"
	"bytes"
	"errors"
	"io"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/d0u9/homedash-glance/internal/mapping/jq"

	"github.com/santhosh-tekuri/jsonschema/v6"
	"github.com/santhosh-tekuri/jsonschema/v6/kind"
)

// TestContractSuite is the contract guard (docs/guards.md): every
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
	details, _ := filepath.Glob("../examples/*/samples/*/*.json") // detail responses, such as bars
	files = append(files, details...)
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
		checkMapped(t, r, f, filepath.Join(filepath.Dir(f), "input.json"))
	}
	// An example's own mapping has the samples of the detail it is named after.
	mappings, _ := filepath.Glob("../examples/*/mappings/*.jq")
	for _, f := range mappings {
		detail := strings.TrimSuffix(filepath.Base(f), ".jq")
		inputs, _ := filepath.Glob(filepath.Join(filepath.Dir(f), "../samples", detail, "*.json"))
		if len(inputs) == 0 {
			t.Errorf("%s: no samples", f)
		}
		for _, in := range inputs {
			checkMapped(t, r, f, in)
		}
	}
}

// checkMapped runs a mapping on an input and checks the result as a native sample.
func checkMapped(t *testing.T, r Registry, mapping, input string) {
	t.Helper()
	src, err1 := os.ReadFile(mapping)
	in, err2 := os.ReadFile(input)
	if err := errors.Join(err1, err2); err != nil {
		t.Fatal(err)
	}
	m, err := jq.Compile(mapping, string(src))
	if err != nil {
		t.Fatal(err)
	}
	out, err := m.Map(in)
	if err != nil {
		t.Errorf("%s: %v", mapping, err)
		return
	}
	checkSample(t, r, mapping, out)
}

// checkSample validates an envelope and its data against the kind it names.
func checkSample(t *testing.T, r Registry, name string, b []byte) {
	t.Helper()
	if err := r.ValidateSample(b); err != nil {
		t.Errorf("%s: %v", name, err)
	}
}

// TestViolationsDoNotQuoteValues: violations are logged, so they name the
// place and the rule, never the value.
func TestViolationsDoNotQuoteValues(t *testing.T) {
	schema := `{"$schema":"https://json-schema.org/draft/2020-12/schema",
		"$id":"https://homedash-glance.contracts/example/schema.json","type":"object","properties":{
		"format":{"format":"date-time"},"zone":{"format":"iana-time-zone"},"pattern":{"pattern":"^a$"},
		"enum":{"enum":["a","b"]},"const":{"const":"a"},"type":{"type":"object"},"length":{"maxLength":1},
		"min":{"minimum":987654322},"max":{"maximum":1},"xmin":{"exclusiveMinimum":987654321},
		"xmax":{"exclusiveMaximum":1},"multiple":{"multipleOf":2}}}`
	spec := "id: example.kind\nversion: 1\nkind: message\nowner: example\nproducer: example\nconsumer: example\n" +
		"schema: schema.json\nunique: [/ids/*]\nreferences: [{from: /ref, to: /ids/*}]\n"
	r, err := NewRegistry(fstest.MapFS{
		"example/contract.yaml": {Data: []byte(spec)},
		"example/schema.json":   {Data: []byte(schema)},
	})
	if err != nil {
		t.Fatal(err)
	}
	check := func(doc string, want int) {
		t.Helper()
		vs, err := r["example.kind"].Check([]byte(doc))
		if err != nil || len(vs) != want {
			t.Errorf("%s: got %v, %v; want %d violations", doc, vs, err, want)
		}
		for _, v := range vs {
			if strings.Contains(v.Message, "private") || strings.Contains(v.Message, "987654321") {
				t.Errorf("%s quotes the value: %s", v.At, v.Message)
			}
		}
	}
	for _, name := range []string{"format", "zone", "pattern", "enum", "const", "type", "length"} {
		check(`{"`+name+`":"example-private"}`, 1)
	}
	for _, name := range []string{"min", "max", "xmin", "xmax", "multiple"} {
		check(`{"`+name+`":987654321}`, 1)
	}
	check(`{"ids":["example-private","example-private"],"ref":"other-private"}`, 2)
}

// TestExport: the archive holds every contract file of the repository, so
// another program can check its data and run the vectors from it.
func TestExport(t *testing.T) {
	var out bytes.Buffer
	if err := Export(&out); err != nil {
		t.Fatal(err)
	}
	got := fstest.MapFS{}
	for tr := tar.NewReader(&out); ; {
		h, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		b, err := io.ReadAll(tr)
		if err != nil {
			t.Fatal(err)
		}
		got[h.Name] = &fstest.MapFile{Data: b, Mode: h.FileInfo().Mode()}
	}
	err := fs.WalkDir(os.DirFS("."), ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || path.Dir(name) == "." {
			return err // the Go files beside the contract directories
		}
		if want := read(t, os.DirFS("."), name); got[name] == nil || !bytes.Equal(got[name].Data, want) {
			t.Errorf("%s is missing or differs", name)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := NewRegistry(got); err != nil {
		t.Errorf("exported contracts do not load: %v", err)
	}
}

// TestNotAllowed: a forbidden value is reported with the names beside it, if
// there are any.
func TestNotAllowed(t *testing.T) {
	doc := map[string]any{"list": []any{"x"}, "only": map[string]any{"a": 1}, "two": map[string]any{"a": 1, "b": 2}}
	for _, tc := range []struct {
		loc  []string
		want string
	}{
		{[]string{"list", "0"}, "not allowed"},
		{[]string{"only", "a"}, "not allowed"},
		{[]string{"two", "a"}, "not allowed together with b"},
	} {
		e := &jsonschema.ValidationError{InstanceLocation: tc.loc, ErrorKind: &kind.FalseSchema{}}
		if got := message(doc, e, pointer(tc.loc)); got != tc.want {
			t.Errorf("%v: %q, want %q", tc.loc, got, tc.want)
		}
	}
}
