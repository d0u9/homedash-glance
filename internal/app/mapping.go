package app

import (
	"os"

	"github.com/d0u9/homedash-glance/internal/mapping/jq"
	"github.com/d0u9/homedash-glance/internal/regular"
)

// loadMapping reads and compiles one source's jq mapping. The file name
// was checked by config.Validate, and the root keeps symbolic links in dir.
func loadMapping(dir, name string) (*jq.Mapping, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	src, err := (regular.Tree{FS: root.FS()}).ReadFile(name)
	if err != nil {
		return nil, err
	}
	return jq.Compile(name, string(src))
}
