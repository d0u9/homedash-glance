package app

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/config"
	"github.com/d0u9/homedash-glance/internal/data"
	"github.com/d0u9/homedash-glance/internal/mapping/jq"
	"github.com/d0u9/homedash-glance/internal/regular"
)

// loadMapping reads and compiles the jq mapping of a source or a detail. The file name
// was checked by config.Validate, so it cannot leave dir.
func (d dirs) loadMapping(m config.Mapping) (*jq.Mapping, error) {
	_, name, qualified := m.RecipeOwner()
	if qualified {
		return d.plugins.Recipe(string(m))
	}
	return compileMapping(d.mappings, name)
}

// compileMapping reads the regular file name under dir and compiles it.
func compileMapping(dir, name string) (*jq.Mapping, error) {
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

// Map runs a mapping file on input and checks the result against the kind it
// names, with the accept path's size limit, without a configuration. Other
// programs use it to test what a mapping makes of their data.
func Map(mappingPath string, input []byte) ([]byte, error) {
	if len(input) > data.MaxEntryBytes {
		return nil, fmt.Errorf("input exceeds the size limit of %d bytes", data.MaxEntryBytes)
	}
	m, err := compileMapping(filepath.Dir(mappingPath), filepath.Base(mappingPath))
	if err != nil {
		return nil, err
	}
	out, err := m.Map(input)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", mappingPath, jq.Detailed(err))
	}
	reg, err := contracts.NewRegistry(contracts.Files)
	if err != nil {
		return nil, err
	}
	if err := reg.ValidateSample(out); err != nil {
		return nil, fmt.Errorf("%s: %w", mappingPath, err)
	}
	return out, nil
}
