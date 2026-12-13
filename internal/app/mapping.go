package app

import (
	"os"
	"path/filepath"

	"github.com/d0u9/homedash-glance/internal/mapping/jq"
)

// mappingsDir resolves the configured mappings directory: a relative path
// is relative to the configuration file.
func mappingsDir(configPath, dir string) string {
	if dir == "" || filepath.IsAbs(dir) {
		return dir
	}
	return filepath.Join(filepath.Dir(configPath), dir)
}

// loadMapping reads and compiles one source's jq mapping. The file name
// was checked by config.Validate, and the root keeps symbolic links in dir.
func loadMapping(dir, name string) (*jq.Mapping, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	src, err := root.ReadFile(name)
	if err != nil {
		return nil, err
	}
	return jq.Compile(name, string(src))
}
