package file

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

func TestFetch(t *testing.T) {
	path := filepath.Join(t.TempDir(), "layout.json")
	if err := os.WriteFile(path, []byte(`{"items":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	mtime := time.Date(2026, 1, 2, 3, 4, 5, 6, time.UTC)
	if err := os.Chtimes(path, mtime, mtime); err != nil {
		t.Fatal(err)
	}
	s, err := New(path, "homedash.layout", 1).Fetch(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var env map[string]any
	if err := json.Unmarshal(s.Payload, &env); err != nil {
		t.Fatal(err)
	}
	want := map[string]any{"contract": "homedash.layout", "contract_version": 1.0, "data_version": "1767323045000000006",
		"observed_at": nil, "max_silence_seconds": nil, "data": map[string]any{"items": []any{}}}
	for k, v := range want {
		got, _ := json.Marshal(env[k])
		w, _ := json.Marshal(v)
		if string(got) != string(w) {
			t.Errorf("%s = %s, want %s", k, got, w)
		}
	}
}

func TestRestoredOlderFileStillGrows(t *testing.T) {
	path := filepath.Join(t.TempDir(), "layout.json")
	f := New(path, "homedash.layout", 1)
	version := func(body string, mtime time.Time) string {
		t.Helper()
		if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, mtime, mtime); err != nil {
			t.Fatal(err)
		}
		s, err := f.Fetch(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		var env struct {
			DataVersion string `json:"data_version"`
		}
		if err := json.Unmarshal(s.Payload, &env); err != nil {
			t.Fatal(err)
		}
		return env.DataVersion
	}
	newer, older := time.Unix(2000, 0), time.Unix(1000, 0)
	v1 := version(`{"items":[1]}`, newer)
	if v1 != "2000000000000" {
		t.Fatalf("first version %s", v1)
	}
	if v := version(`{"items":[1]}`, newer); v != v1 {
		t.Errorf("unchanged file: version %s, want %s", v, v1)
	}
	if v := version(`{"items":[2]}`, older); v != "2000000000001" {
		t.Errorf("restored older file: version %s, want 2000000000001", v)
	}
}

func TestFetchErrors(t *testing.T) {
	dir := t.TempDir()
	bad := filepath.Join(dir, "bad.json")
	if err := os.WriteFile(bad, []byte(`{`), 0o600); err != nil {
		t.Fatal(err)
	}
	for path, code := range map[string]string{bad: data.CodeInvalidJSON, filepath.Join(dir, "none.json"): data.CodeUnreachable} {
		_, err := New(path, "homedash.layout", 1).Fetch(t.Context())
		var ae *data.AcquisitionError
		if !errors.As(err, &ae) || ae.Code != code {
			t.Errorf("%s: err %v, want %s", filepath.Base(path), err, code)
		}
	}
}

func TestCanceledFetch(t *testing.T) {
	f := New(t.TempDir(), "homedash.layout", 1)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := f.Fetch(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled: %v", err)
	}
	if _, err := f.Fetch(t.Context()); err == nil {
		t.Fatal("accepted directory")
	}
}
