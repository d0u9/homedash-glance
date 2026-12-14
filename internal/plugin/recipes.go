package plugin

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"regexp"

	"github.com/d0u9/homedash-glance/internal/mapping/jq"
	"github.com/d0u9/homedash-glance/internal/regular"
)

type recipes map[string]*jq.Mapping

var recipeName = regexp.MustCompile(`^[a-z0-9_-]+$`)

func loadRecipes(tree regular.Tree, id string) (recipes, error) {
	base := id + "/recipes"
	dirs, err := fs.ReadDir(tree, base)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, errors.New("invalid recipes directory")
	}
	out := recipes{}
	for _, dir := range dirs {
		if !dir.IsDir() || !recipeName.MatchString(dir.Name()) {
			return nil, errors.New("invalid recipe name")
		}
		name := dir.Name()
		path := base + "/" + name + "/"
		file := name + ".jq"
		raw, err := tree.ReadFile(path + file)
		if err != nil {
			return nil, fmt.Errorf("missing recipe %s", name)
		}
		input, err := tree.ReadFile(path + "input.json")
		if err != nil || !json.Valid(input) {
			return nil, fmt.Errorf("invalid recipe input %s", name)
		}
		key := id + "/" + file
		program, err := jq.Compile(key, string(raw))
		if err != nil {
			return nil, fmt.Errorf("invalid recipe %s", name)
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
