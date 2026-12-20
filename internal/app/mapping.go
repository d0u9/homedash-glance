package app

import (
	"github.com/d0u9/homedash-glance/internal/config"
	"github.com/d0u9/homedash-glance/internal/regular"
	"os"

	"github.com/d0u9/homedash-glance/internal/mapping/jq"
)

// loadMapping reads and compiles the jq mapping of a source or a detail. The file name
// was checked by config.Validate, so it cannot leave dir.
func (d dirs) loadMapping(m config.Mapping) (*jq.Mapping, error) {
	_, name, qualified := m.RecipeOwner()
	if qualified {
		return d.plugins.Recipe(string(m))
	}
	root, err := os.OpenRoot(d.mappings)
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
