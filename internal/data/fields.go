package data

import (
	"bytes"
	"encoding/json"
	"maps"

	"github.com/d0u9/homedash-glance/internal/jsonptr"
)

// Fields projects raw payloads to the public shape (architecture §6.6).
// It is the only public filter: fields not listed never reach the cache.
type Fields struct {
	all  bool
	ptrs map[string]jsonptr.Pointer
}

// AllFields passes the whole document through unchanged.
func AllFields() Fields { return Fields{all: true} }

// FieldMap maps output names to JSON Pointers into the raw document.
func FieldMap(m map[string]string) (Fields, error) {
	ptrs := make(map[string]jsonptr.Pointer, len(m))
	for name, s := range m {
		p, err := jsonptr.Parse(s)
		if err != nil {
			return Fields{}, err
		}
		ptrs[name] = p
	}
	return Fields{ptrs: ptrs}, nil
}

// adapt returns the projected document. raw must already be valid JSON.
// Pointers with no target are omitted.
func (f Fields) adapt(raw []byte) (json.RawMessage, error) {
	if f.all {
		return bytes.Clone(raw), nil
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var doc any
	if err := dec.Decode(&doc); err != nil {
		return nil, err
	}
	out := make(map[string]any, len(f.ptrs))
	for name, p := range maps.All(f.ptrs) {
		if v, ok := p.Get(doc); ok {
			out[name] = v
		}
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(out); err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(buf.Bytes(), []byte("\n")), nil
}
