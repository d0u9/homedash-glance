package app

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/d0u9/homedash-glance/internal/config"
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
	if _, err := (dirs{mappings: dir}).loadMapping(config.Source{Mapping: "in.jq"}); err != nil {
		t.Error(err)
	}
	if _, err := (dirs{mappings: dir}).loadMapping(config.Source{Mapping: "out.jq"}); err == nil {
		t.Error("followed a link out of the directory")
	}
}
