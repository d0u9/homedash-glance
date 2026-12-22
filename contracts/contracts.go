// Package contracts holds the contracts homedash-glance owns and checks
// documents against them. Each directory is one contract: contract.yaml,
// its schema, and valid and invalid samples. The directory is the list.
package contracts

import (
	"archive/tar"
	"bytes"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"path"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/santhosh-tekuri/jsonschema/v6"
	"github.com/santhosh-tekuri/jsonschema/v6/kind"
	"go.yaml.in/yaml/v4"
)

// Files is every contract directory, embedded: the versions this build
// implements (AGENTS.md, External interfaces).
//
//go:embed */*.yaml */*.json */valid/*.json */invalid/*.json
var Files embed.FS

// Export writes every contract directory to w as a tar archive.
func Export(w io.Writer) error {
	tw := tar.NewWriter(w)
	if err := tw.AddFS(Files); err != nil {
		return err
	}
	return tw.Close()
}

// baseURL is the $id prefix every schema uses; it is resolved inside Files.
const baseURL = "https://homedash-glance.contracts/"

// Reference declares that each value at From must equal a value at To.
type Reference struct {
	From string `yaml:"from"`
	To   string `yaml:"to"`
}

// Spec is one contract.yaml.
type Spec struct {
	ID         string            `yaml:"id"`
	Version    int               `yaml:"version"`
	Kind       string            `yaml:"kind"` // message or types
	Owner      string            `yaml:"owner"`
	Producer   string            `yaml:"producer"`
	Consumer   string            `yaml:"consumer"`
	Schema     string            `yaml:"schema"`
	Invalid    map[string]string `yaml:"invalid"` // sample file: where it must fail
	Unique     []string          `yaml:"unique"`
	References []Reference       `yaml:"references"`
}

// Contract is a loaded contract: its directory, spec and compiled schema.
type Contract struct {
	Dir        string
	Spec       Spec
	schema     *jsonschema.Schema
	sourceKind bool
}

// Load reads and compiles every contract in fsys.
func Load(fsys fs.FS) ([]Contract, error) {
	dirs, err := fs.Glob(fsys, "*/contract.yaml")
	if err != nil {
		return nil, err
	}
	c := jsonschema.NewCompiler()
	c.AssertFormat()
	c.RegisterFormat(&jsonschema.Format{Name: "iana-time-zone", Validate: validateTimeZone})
	loader := fsLoader{fsys: fsys, sourceKinds: make(map[string]bool)}
	c.UseLoader(jsonschema.SchemeURLLoader{"https": loader})
	out := make([]Contract, 0, len(dirs))
	for _, f := range dirs {
		dir := path.Dir(f)
		spec, err := readSpec(fsys, f)
		if err != nil {
			return nil, err
		}
		url := baseURL + dir + "/" + spec.Schema
		s, err := c.Compile(url)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", dir, err)
		}
		out = append(out, Contract{Dir: dir, Spec: spec, schema: s, sourceKind: loader.sourceKinds[url]})
	}
	return out, nil
}

func validateTimeZone(value any) error {
	name, ok := value.(string)
	if !ok {
		return nil
	}
	if name == "" || name == "Local" {
		return errors.New("expected an IANA time zone")
	}
	_, err := time.LoadLocation(name)
	return err
}

func readSpec(fsys fs.FS, name string) (Spec, error) {
	b, err := fs.ReadFile(fsys, name)
	if err != nil {
		return Spec{}, err
	}
	var s Spec
	dec := yaml.NewDecoder(bytes.NewReader(b))
	dec.KnownFields(true)
	if err := dec.Decode(&s); err != nil {
		return Spec{}, fmt.Errorf("%s: %w", name, err)
	}
	return s, nil
}

type fsLoader struct {
	fsys        fs.FS
	sourceKinds map[string]bool
}

func (l fsLoader) Load(url string) (any, error) {
	name, ok := strings.CutPrefix(url, baseURL)
	if !ok {
		return nil, fmt.Errorf("schema %s is outside the contracts", url)
	}
	b, err := fs.ReadFile(l.fsys, name)
	if errors.Is(err, fs.ErrNotExist) && name == "common/schema.json" {
		b, err = Files.ReadFile(name)
	}
	if err != nil {
		return nil, err
	}
	doc, err := jsonschema.UnmarshalJSON(bytes.NewReader(b))
	if obj, ok := doc.(map[string]any); ok {
		l.sourceKinds[url] = obj["x-source-kind"] == true
	}
	return doc, err
}

// Violation is one way a document breaks a contract, at a JSON Pointer. At is
// empty for the whole document and for a bad property name.
// Message never quotes a value of the document: it reaches the log, and the
// document may be private. It may name a property.
type Violation struct {
	At      string
	Message string
}

// Check returns every violation of doc against the contract: the schema
// first, then the declared unique and reference rules.
func (c Contract) Check(doc []byte) ([]Violation, error) {
	v, err := jsonschema.UnmarshalJSON(bytes.NewReader(doc))
	if err != nil {
		return nil, err
	}
	if err := c.schema.Validate(v); err != nil {
		ve, ok := err.(*jsonschema.ValidationError)
		if !ok {
			return nil, err
		}
		return leaves(v, ve, nil), nil
	}
	out := checkUnique(v, c.Spec.Unique)
	return append(out, checkReferences(v, c.Spec.References)...), nil
}

func leaves(doc any, e *jsonschema.ValidationError, out []Violation) []Violation {
	if len(e.Causes) == 0 {
		at := pointer(e.InstanceLocation)
		return append(out, Violation{At: at, Message: message(doc, e, at)})
	}
	if k, ok := e.ErrorKind.(*kind.PropertyNames); ok {
		// The causes are about the name alone and have no location. Nor is
		// e's usable: the library (v6.0.3) shares its memory with the rest of
		// the validation, which overwrites it. So the message names the property.
		for _, c := range e.Causes {
			for _, v := range leaves(doc, c, nil) {
				out = append(out, Violation{Message: fmt.Sprintf("property name '%s': %s", k.Property, v.Message)})
			}
		}
		return out
	}
	for _, c := range e.Causes {
		out = leaves(doc, c, out)
	}
	return out
}

// message describes a schema error without the value that caused it. The
// library quotes that value for the kinds listed here; for the others it
// gives types, counts, property names and what the schema wants.
func message(doc any, e *jsonschema.ValidationError, at string) string {
	switch k := e.ErrorKind.(type) {
	case *kind.Format:
		return "value is not a valid " + k.Want
	case *kind.FalseSchema:
		if names := siblings(doc, e.InstanceLocation); len(names) > 0 {
			return "not allowed together with " + strings.Join(names, ", ")
		}
		return "not allowed"
	case *kind.Pattern:
		return fmt.Sprintf("value does not match pattern '%s'", k.Want)
	case *kind.Minimum, *kind.Maximum, *kind.ExclusiveMinimum, *kind.ExclusiveMaximum,
		*kind.MultipleOf, *kind.ContentEncoding, *kind.ContentMediaType:
		return fmt.Sprintf("value fails '%s'", strings.Join(k.KeywordPath(), "/"))
	}
	return strings.TrimPrefix(e.Error(), "at '"+at+"': ")
}

// siblings are the names of the other properties beside the one at loc.
func siblings(doc any, loc []string) []string {
	for i, token := range loc {
		switch v := doc.(type) {
		case map[string]any:
			if i == len(loc)-1 {
				names := slices.Sorted(maps.Keys(v))
				return slices.DeleteFunc(names, func(n string) bool { return n == token })
			}
			doc = v[token]
		case []any:
			n, err := strconv.Atoi(token)
			if err != nil || n < 0 || n >= len(v) {
				return nil
			}
			doc = v[n]
		}
	}
	return nil
}

func pointer(tokens []string) string {
	var b strings.Builder
	for _, t := range tokens {
		b.WriteString("/" + strings.NewReplacer("~", "~0", "/", "~1").Replace(t))
	}
	return b.String()
}

func checkUnique(doc any, patterns []string) []Violation {
	var out []Violation
	for _, p := range patterns {
		seen := map[any]bool{}
		for _, m := range expand(doc, p) {
			if m.value == nil {
				continue // null is no value, so it repeats freely
			}
			if seen[m.value] {
				out = append(out, Violation{At: m.at, Message: "value is used twice"})
			}
			seen[m.value] = true
		}
	}
	return out
}

func checkReferences(doc any, refs []Reference) []Violation {
	var out []Violation
	for _, r := range refs {
		targets := expand(doc, r.To)
		for _, m := range expand(doc, r.From) {
			if m.value == nil {
				continue // null references nothing
			}
			if !slices.ContainsFunc(targets, func(t match) bool { return t.value == m.value }) {
				out = append(out, Violation{At: m.at, Message: "value is not one of " + r.To})
			}
		}
	}
	return out
}

type match struct {
	at    string
	value any
}

// expand resolves a JSON Pointer whose "*" segments stand for every array
// element.
func expand(doc any, pattern string) []match {
	cur := []match{{at: "", value: doc}}
	for _, seg := range strings.Split(strings.TrimPrefix(pattern, "/"), "/") {
		var next []match
		for _, m := range cur {
			next = append(next, step(m, seg)...)
		}
		cur = next
	}
	return cur
}

func step(m match, seg string) []match {
	switch v := m.value.(type) {
	case []any:
		if seg != "*" {
			return nil
		}
		out := make([]match, len(v))
		for i, e := range v {
			out[i] = match{at: fmt.Sprintf("%s/%d", m.at, i), value: e}
		}
		return out
	case map[string]any:
		if e, ok := v[seg]; ok {
			return []match{{at: m.at + "/" + seg, value: e}}
		}
	}
	return nil
}

// Registry is the loaded contracts by id. It implements the core's
// Validator.
type Registry map[string]Contract

// NewRegistry loads every contract in fsys.
func NewRegistry(fsys fs.FS) (Registry, error) {
	list, err := Load(fsys)
	if err != nil {
		return nil, err
	}
	r := make(Registry, len(list))
	for _, c := range list {
		if prev, ok := r[c.Spec.ID]; ok {
			return nil, fmt.Errorf("contract %s declared by both %s and %s", c.Spec.ID, prev.Dir, c.Dir)
		}
		r[c.Spec.ID] = c
	}
	return r, nil
}

// Version is the version of a source kind, and whether one exists.
func (r Registry) Version(id string) (int, bool) {
	c, ok := r[id]
	return c.Spec.Version, ok && c.sourceKind
}

// maxReported caps the violations one error lists.
const maxReported = 5

// Validate returns nil when doc follows the contract, or an error listing
// its first violations by JSON Pointer.
// ValidateSample checks an envelope and then its data against the kind the
// envelope names.
func (r Registry) ValidateSample(b []byte) error {
	if err := r.Validate("homedash.envelope", b); err != nil {
		return err
	}
	var env struct {
		Contract string          `json:"contract"`
		Data     json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(b, &env); err != nil {
		return err
	}
	return r.Validate(env.Contract, env.Data)
}

func (r Registry) Validate(id string, doc []byte) error {
	c, ok := r[id]
	if !ok {
		return fmt.Errorf("unknown contract %s", id)
	}
	vs, err := c.Check(doc)
	if err != nil || len(vs) == 0 {
		return err
	}
	parts := make([]string, 0, maxReported+1)
	for _, v := range vs[:min(len(vs), maxReported)] {
		parts = append(parts, strings.TrimPrefix(v.At+": ", ": ")+v.Message)
	}
	if n := len(vs) - maxReported; n > 0 {
		parts = append(parts, fmt.Sprintf("and %d more", n))
	}
	return errors.New(strings.Join(parts, "; "))
}
