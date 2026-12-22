package data

import (
	"encoding/json/v2"
	"errors"
	"strings"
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
		{"mapping error", mapperFunc(func([]byte) ([]byte, error) { return nil, errors.New("cannot add: string (\"s3cret\")") }), CodeMappingFailed},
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
		case aerr != nil && strings.Contains(aerr.Message, "s3cret"):
			t.Errorf("%s: the browser message quotes the input: %s", tc.name, aerr.Message)
		}
	}
}

type quotingValidator struct{}

func (quotingValidator) Validate(_ string, doc []byte) error {
	return errors.New(string(doc))
}

func TestMappedRejectionDoesNotQuoteData(t *testing.T) {
	src := testSource()
	src.spec.Validator = quotingValidator{}
	src.spec.Mapper = mapperFunc(func(b []byte) ([]byte, error) { return b, nil })
	_, err := src.prepare(env("1", `{"value":"example-private"}`), time.Now())
	if err == nil || err.Code != CodeRejected || strings.Contains(err.Message, "example-private") {
		t.Fatalf("public error %v", err)
	}
}

func TestDecodeErrorDoesNotQuoteData(t *testing.T) {
	var env Envelope
	err := json.Unmarshal([]byte(`{"observed_at":"example-private"}`), &env)
	if err == nil {
		t.Fatal("bad time accepted")
	}
	if got := decodeError(err).Error(); strings.Contains(got, "private") || !strings.Contains(got, "/observed_at") {
		t.Fatalf("got %q", got)
	}
}
