package jsonptr

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

// The vectors are shared with the TypeScript implementation.
type vectors struct {
	Doc   any `json:"doc"`
	Cases []struct {
		Ptr   string `json:"ptr"`
		Found bool   `json:"found"`
		Value any    `json:"value"`
	} `json:"cases"`
	Invalid []string `json:"invalid"`
}

func TestSharedVectors(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/pointer/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v vectors
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	for _, tc := range v.Cases {
		p, err := Parse(tc.Ptr)
		if err != nil {
			t.Fatalf("Parse(%q): %v", tc.Ptr, err)
		}
		got, ok := p.Get(v.Doc)
		if ok != tc.Found || (ok && !reflect.DeepEqual(got, tc.Value)) {
			t.Errorf("%q: got %v %v, want %v %v", tc.Ptr, got, ok, tc.Value, tc.Found)
		}
	}
	for _, s := range v.Invalid {
		if _, err := Parse(s); err == nil {
			t.Errorf("Parse(%q): want error", s)
		}
	}
}
