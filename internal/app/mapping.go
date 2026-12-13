package app

import (
	"os"
	"path/filepath"

	"github.com/d0u9/homedash-glance/internal/mapping/jq"
)

// loadMapping reads and compiles one source's jq mapping. The file name
// was checked by config.Validate, so it cannot leave dir.
func loadMapping(dir, name string) (*jq.Mapping, error) {
	src, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil {
		return nil, err
	}
	return jq.Compile(name, string(src))
}
