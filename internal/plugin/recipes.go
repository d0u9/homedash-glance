package plugin

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"regexp"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/mapping/jq"
	"github.com/d0u9/homedash-glance/internal/regular"
)

type recipes map[string]*jq.Mapping

var recipeName = regexp.MustCompile(`^[a-z0-9_-]+$`)

// loadRecipes compiles each recipe and runs it on its input.json; the
// output must be a valid sample of the kind it names.
func loadRecipes(tree regular.Tree, id string, reg contracts.Registry) (recipes, error) {
	base := id + "/recipes"
	dirs, err := fs.ReadDir(tree, base)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("recipes: %w", err)
	}
	out := recipes{}
	for _, dir := range dirs {
		if !dir.IsDir() || !recipeName.MatchString(dir.Name()) {
			return nil, fmt.Errorf("recipe %q: must be a directory named %s", dir.Name(), recipeName)
		}
		name := dir.Name()
		path := base + "/" + name + "/"
		file := name + ".jq"
		raw, err := tree.ReadFile(path + file)
		if err != nil {
			return nil, fmt.Errorf("recipe %s: missing %s", name, file)
		}
		input, err := tree.ReadFile(path + "input.json")
		if err != nil || !json.Valid(input) {
			return nil, fmt.Errorf("recipe %s: input.json is missing or not JSON", name)
		}
		key := id + "/" + file
		program, err := jq.Compile(key, string(raw))
		if err != nil {
			return nil, fmt.Errorf("recipe %s: %w", name, err)
		}
		sample, err := program.Map(input)
		if err == nil {
			err = reg.ValidateSample(sample)
		}
		if err != nil {
			return nil, fmt.Errorf("recipe %s: output on input.json: %w", name, jq.Detailed(err))
		}
		out[key] = program
	}
	return out, nil
}

func (c Catalog) Recipe(name string) (*jq.Mapping, error) {
	m, ok := c.recipes[name]
	if !ok {
		return nil, fmt.Errorf("unknown plugin recipe %q", name)
	}
	return m, nil
}
