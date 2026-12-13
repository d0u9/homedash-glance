package file

import (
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
