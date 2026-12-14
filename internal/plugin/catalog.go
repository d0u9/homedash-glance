// Package plugin implements homedash.plugin v1. Nothing here executes JS.
package plugin

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"strings"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/regular"
)

type Manifest struct {
	ID      string   `json:"id"`
	Version string   `json:"version"`
	API     int      `json:"api_version"`
	Widgets []string `json:"widgets"`
	Kinds   []string `json:"kinds"`
}

type Entry struct {
	Manifest
	Entry   string   `json:"entry"`
	Locales []string `json:"locales"`
}

type Status struct {
	ID      string  `json:"id"`
	Version string  `json:"version"`
	Error   *string `json:"error"`
}

type Catalog struct {
	entries  []Entry
	statuses []Status
	files    map[string][]byte
	rejected map[string]bool
	recipes  recipes
}

func (c Catalog) Entries() []Entry   { return append([]Entry{}, c.entries...) }
func (c Catalog) Statuses() []Status { return append([]Status{}, c.statuses...) }
func (c Catalog) Rejected(kind string) bool {
	id, _, _ := strings.Cut(kind, ".")
	return id != "homedash" && c.rejected[id]
}
func (c Catalog) File(name string) ([]byte, bool) { b, ok := c.files[name]; return b, ok }

type candidate struct {
	entry Entry
	dir   string
	err   error
}

func manifest(reg contracts.Registry, dir string, raw []byte) candidate {
	c := candidate{dir: dir}
	if err := reg.Validate("homedash.plugin", raw); err != nil {
		c.err = errors.New("manifest")
		return c
	}
	if json.Unmarshal(raw, &c.entry.Manifest) != nil {
		c.err = errors.New("manifest")
		return c
	}
	m := c.entry.Manifest
	switch {
	case m.ID != dir:
		c.err = errors.New("directory")
	case m.API != reg["homedash.plugin"].Spec.Version:
		c.err = fmt.Errorf("api_version: plugin %d, host %d", m.API, reg["homedash.plugin"].Spec.Version)
	}
	return c
}

func Load(dir string, reg contracts.Registry) (Catalog, error) {
	c := Catalog{files: map[string][]byte{}, rejected: map[string]bool{}, recipes: recipes{}}
	if dir == "" {
		return c, nil
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return c, err
	}
	defer root.Close()
	tree := regular.Tree{FS: root.FS()}
	entries, err := fs.ReadDir(tree, ".")
	if err != nil {
		return c, err
	}
	owners := map[string]string{}
	for _, e := range entries {
		if !e.IsDir() && e.Type()&fs.ModeSymlink == 0 {
			continue
		}
		name := e.Name()
		// manifest reports a file that could not be read as missing.
		raw, _ := tree.ReadFile(name + "/plugin.json")
		item := manifest(reg, name, raw)
		if id := item.entry.ID; id != "" {
			if other, exists := owners[id]; exists {
				return c, conflict(id, other, name)
			}
			owners[id] = name
		}
		if err := c.add(tree, item, reg); err != nil {
			return c, err
		}
	}
	return c, nil
}

func conflict(key, a, b string) error { return fmt.Errorf("conflict %q between %s and %s", key, a, b) }

func (c *Catalog) add(tree regular.Tree, item candidate, reg contracts.Registry) error {
	status := Status{ID: item.dir, Version: item.entry.Version}
	if item.err == nil {
		m := item.entry.Manifest
		for _, name := range m.Kinds {
			id := m.ID + "." + name
			if other, ok := reg[id]; ok {
				return conflict(id, other.Spec.Owner, item.dir)
			}
		}
		if m.ID == "homedash" {
			return conflict(m.ID, "built-in namespace", item.dir)
		}
		staged, err := stage(tree, item.entry)
		if err == nil {
			maps.Copy(reg, staged.kinds)
			maps.Copy(c.files, staged.files)
			maps.Copy(c.recipes, staged.recipes)
			c.entries = append(c.entries, staged.entry)
		}
		item.err = err
	}
	if item.err != nil {
		msg := item.err.Error()
		status.Error = &msg
		c.rejected[item.dir] = true
	}
	c.statuses = append(c.statuses, status)
	return nil
}

type loaded struct {
	recipes recipes
	entry   Entry
	kinds   contracts.Registry
	files   map[string][]byte
}

func stage(tree regular.Tree, entry Entry) (loaded, error) {
	result := loaded{entry: entry, files: map[string][]byte{}}
	prefix := entry.ID + "/"
	result.entry.Entry = "/plugins/" + prefix + "index.js"
	result.entry.Locales = []string{}
	if err := result.modules(tree, "index.js"); err != nil {
		return loaded{}, err
	}
	recipes, err := loadRecipes(tree, entry.ID)
	if err != nil {
		return loaded{}, err
	}
	result.recipes = recipes
	locales, err := fs.ReadDir(tree, prefix+"locales")
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return loaded{}, errors.New("locales")
	}
	for _, e := range locales {
		if !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		name := prefix + "locales/" + e.Name()
		raw, err := tree.ReadFile(name)
		var dictionary map[string]string
		if err != nil || json.Unmarshal(raw, &dictionary) != nil || dictionary == nil {
			return loaded{}, errors.New("locale")
		}
		result.files[name] = raw
		result.entry.Locales = append(result.entry.Locales, strings.TrimSuffix(e.Name(), ".json"))
	}
	if len(entry.Kinds) == 0 {
		return result, nil
	}
	kinds, err := fs.Sub(tree, prefix+"kinds")
	if err != nil {
		return loaded{}, err
	}
	result.kinds, err = contracts.NewRegistry(kinds)
	if err != nil || len(result.kinds) != len(entry.Kinds) {
		return loaded{}, errors.New("invalid kind contracts")
	}
	for _, name := range entry.Kinds {
		id := entry.ID + "." + name
		v, ok := result.kinds.Version(id)
		if !ok || v < 1 || result.kinds[id].Dir != name {
			return loaded{}, fmt.Errorf("invalid kind %s", id)
		}
	}
	return result, nil
}
