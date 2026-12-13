// Package contracts holds the contracts homedash-glance owns and checks
// documents against them. Each directory is one contract: contract.yaml,
// its schema, and valid and invalid samples. The directory is the list.
package contracts

import (
	"bytes"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"path"
	"strings"

	"github.com/santhosh-tekuri/jsonschema/v6"
	"github.com/santhosh-tekuri/jsonschema/v6/kind"
	"go.yaml.in/yaml/v4"
)

// Files is every contract directory, embedded: the versions this build
// implements (AGENTS.md, External interfaces).
//
//go:embed */contract.yaml */schema.json */valid/*.json */invalid/*.json
var Files embed.FS

// baseURL is the $id prefix every schema uses; it is resolved inside Files.
const baseURL = "https://homedash-glance.contracts/"

// Spec is one contract.yaml.
type Spec struct {
	ID       string            `yaml:"id"`
	Version  int               `yaml:"version"`
	Kind     string            `yaml:"kind"` // message or types
	Owner    string            `yaml:"owner"`
	Producer string            `yaml:"producer"`
	Consumer string            `yaml:"consumer"`
	Schema   string            `yaml:"schema"`
	Invalid  map[string]string `yaml:"invalid"` // sample file: where it must fail
}

// Contract is a loaded contract: its directory, spec and compiled schema.
type Contract struct {
	Dir    string
	Spec   Spec
	schema *jsonschema.Schema
}

// Load reads and compiles every contract in fsys.
func Load(fsys fs.FS) ([]Contract, error) {
	dirs, err := fs.Glob(fsys, "*/contract.yaml")
	if err != nil {
		return nil, err
	}
	c := jsonschema.NewCompiler()
	c.AssertFormat()
	c.UseLoader(jsonschema.SchemeURLLoader{"https": fsLoader{fsys}})
	out := make([]Contract, 0, len(dirs))
	for _, f := range dirs {
		dir := path.Dir(f)
		spec, err := readSpec(fsys, f)
		if err != nil {
			return nil, err
		}
		s, err := c.Compile(baseURL + dir + "/" + spec.Schema)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", dir, err)
		}
		out = append(out, Contract{Dir: dir, Spec: spec, schema: s})
	}
	return out, nil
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

type fsLoader struct{ fsys fs.FS }

func (l fsLoader) Load(url string) (any, error) {
	name, ok := strings.CutPrefix(url, baseURL)
	if !ok {
		return nil, fmt.Errorf("schema %s is outside the contracts", url)
	}
	b, err := fs.ReadFile(l.fsys, name)
	if err != nil {
		return nil, err
	}
	return jsonschema.UnmarshalJSON(bytes.NewReader(b))
}

// Violation is one way a document breaks a contract, at a JSON Pointer.
// Message never quotes a value of the document: it reaches the log, and the
// document may be private. It may name a property.
type Violation struct {
	At      string
	Message string
}

// Check returns every violation of doc against the contract.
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
		return leaves(ve, nil), nil
	}
	return nil, nil
}

func leaves(e *jsonschema.ValidationError, out []Violation) []Violation {
	if len(e.Causes) == 0 {
		at := pointer(e.InstanceLocation)
		return append(out, Violation{At: at, Message: message(e, at)})
	}
	for _, c := range e.Causes {
		out = leaves(c, out)
	}
	return out
}

// message describes a schema error without the value that caused it. The
// library quotes that value for the kinds listed here; for the others it
// gives types, counts, property names and what the schema wants.
func message(e *jsonschema.ValidationError, at string) string {
	switch k := e.ErrorKind.(type) {
	case *kind.Format:
		return "value is not a valid " + k.Want
	case *kind.Pattern:
		return fmt.Sprintf("value does not match pattern '%s'", k.Want)
	case *kind.Minimum, *kind.Maximum, *kind.ExclusiveMinimum, *kind.ExclusiveMaximum,
		*kind.MultipleOf, *kind.ContentEncoding, *kind.ContentMediaType:
		return fmt.Sprintf("value fails '%s'", strings.Join(k.KeywordPath(), "/"))
	}
	return strings.TrimPrefix(e.Error(), "at '"+at+"': ")
}

func pointer(tokens []string) string {
	var b strings.Builder
	for _, t := range tokens {
		b.WriteString("/" + strings.NewReplacer("~", "~0", "/", "~1").Replace(t))
	}
	return b.String()
}

// Registry is the loaded contracts by id.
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

// maxReported caps the violations one error lists.
const maxReported = 5

// Validate returns nil when doc follows the contract, or an error listing
// its first violations by JSON Pointer.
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
