package data

import (
	"errors"
	"testing"
	"time"
)

// mapperFunc adapts a function to Mapper.
type mapperFunc func([]byte) ([]byte, error)

func (f mapperFunc) Map(doc []byte) ([]byte, error) { return f(doc) }

func TestPrepareMaps(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 30, 0, 0, time.UTC)
	native := env("7", `{"items":[]}`).Payload
	cases := []struct {
		name     string
		mapper   Mapper
		wantCode string
	}{
		{"maps foreign format", mapperFunc(func([]byte) ([]byte, error) { return native, nil }), ""},
		{"mapping error", mapperFunc(func([]byte) ([]byte, error) { return nil, errors.New("boom") }), CodeMappingFailed},
		{"not JSON", mapperFunc(func([]byte) ([]byte, error) { return []byte("{"), nil }), CodeMappingFailed},
		{"too large", mapperFunc(func([]byte) ([]byte, error) { return make([]byte, MaxEntryBytes+1), nil }), CodeTooLarge},
		{"maps into a bad envelope", mapperFunc(func([]byte) ([]byte, error) { return []byte(`{}`), nil }), CodeContractMismatch},
	}
	for _, tc := range cases {
		src := testSource()
		src.spec.Mapper = tc.mapper
		cached, aerr := src.prepare(Sample{Payload: []byte(`{"foreign":true}`)}, now)
		switch {
		case tc.wantCode == "" && (aerr != nil || cached.DataVersion != "7"):
			t.Errorf("%s: got %+v, %v", tc.name, cached, aerr)
		case tc.wantCode != "" && (aerr == nil || aerr.Code != tc.wantCode):
			t.Errorf("%s: err %v, want %s", tc.name, aerr, tc.wantCode)
		}
	}
}
