package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestMappingStaysInDir: a symbolic link does not lead out of mappings_dir.
func TestMappingStaysInDir(t *testing.T) {
	dir, outside := t.TempDir(), filepath.Join(t.TempDir(), "x.jq")
	for path, body := range map[string]string{filepath.Join(dir, "in.jq"): ".", outside: "."} {
		if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(outside, filepath.Join(dir, "out.jq")); err != nil {
		t.Fatal(err)
	}
	if _, err := (dirs{mappings: dir}).loadMapping("in.jq"); err != nil {
		t.Error(err)
	}
	if _, err := (dirs{mappings: dir}).loadMapping("out.jq"); err == nil {
		t.Error("followed a link out of the directory")
	}
}

func TestMap(t *testing.T) {
	sample, err := os.ReadFile("../../contracts/sensor/valid/home.json")
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	write := func(name, src string) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(src), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	// The kind's samples are data only; the mapping adds the envelope.
	envelope := `{contract: "homedash.sensor", contract_version: 1, data_version: "1",
		observed_at: "2026-01-01T00:00:00Z", max_silence_seconds: 60, data: .}`
	if _, err := Map(write("wrap.jq", envelope), sample); err != nil {
		t.Errorf("a valid sample is refused: %v", err)
	}
	for name, src := range map[string]string{
		"broken.jq": "{",
		"bare.jq":   ".",
		"empty.jq":  envelope + " | .data = {}",
		"many.jq":   envelope + " | .,.",
	} {
		if _, err := Map(write(name, src), sample); err == nil || !strings.Contains(err.Error(), name) {
			t.Errorf("%s: error %v does not name the mapping", name, err)
		}
	}
	if _, err := Map(filepath.Join(dir, "missing.jq"), sample); err == nil {
		t.Error("a missing mapping is accepted")
	}
}
