// Package plugin implements homedash.plugin v1. Nothing here executes JS.
package plugin

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"regexp"
	"strings"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/regular"
)

var localeName = regexp.MustCompile(`^[a-zA-Z0-9-]+$`)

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
	kinds    contracts.Registry
	host     host
}

func (c Catalog) Entries() []Entry   { return append([]Entry{}, c.entries...) }
func (c Catalog) Statuses() []Status { return append([]Status{}, c.statuses...) }
func (c Catalog) Rejected(kind string) bool {
	id, _, _ := strings.Cut(kind, ".")
	return id != c.host.Reserved && c.rejected[id]
}

// Kinds is the plugins' contracts, keyed <id>.<kind>. The caller merges it
// into its own registry; Load never writes the registry it is given.
func (c Catalog) Kinds() contracts.Registry       { return maps.Clone(c.kinds) }
func (c Catalog) File(name string) ([]byte, bool) { b, ok := c.files[name]; return b, ok }

type candidate struct {
	entry Entry
	dir   string
	err   error
}

func manifest(reg contracts.Registry, apiVersion int, dir string, raw []byte) candidate {
	c := candidate{dir: dir}
	if err := json.Unmarshal(raw, &c.entry.Manifest); err != nil {
		c.err = errors.New("manifest: plugin.json is missing or not a JSON object")
		return c
	}
	if err := reg.Validate("homedash.plugin", raw); err != nil {
		c.err = errors.New("manifest: plugin.json does not match homedash.plugin v1")
		return c
	}
	m := c.entry.Manifest
	switch {
	case m.ID != dir:
		c.err = fmt.Errorf("directory: id %q does not match directory %q", m.ID, dir)
	case m.API != apiVersion:
		c.err = fmt.Errorf("api_version: plugin %d, host %d", m.API, apiVersion)
	}
	return c
}

func Load(dir string, reg contracts.Registry) (Catalog, error) {
	c := Catalog{files: map[string][]byte{}, rejected: map[string]bool{}, recipes: recipes{}, kinds: contracts.Registry{}}
	if dir == "" {
		return c, nil
	}
	if info, err := os.Lstat(dir); err != nil || !info.IsDir() {
		return c, errors.New("plugins_dir: expected directory, not a link")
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
	c.host, err = hostAPI()
	if err != nil {
		return c, err
	}
	apiVersion := c.host.API
	owners := map[string]string{}
	for _, e := range entries {
		if !e.IsDir() && e.Type()&fs.ModeSymlink == 0 {
			continue
		}
		name := e.Name()
		// manifest reports a file that could not be read as missing.
		raw, _ := tree.ReadFile(name + "/plugin.json")
		item := manifest(reg, apiVersion, name, raw)
		if id := item.entry.ID; id != "" {
			if id == name && item.entry.API == apiVersion {
				if err := item.entry.conflicts(); err != nil {
					return c, err
				}
			}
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
		if m.ID == c.host.Reserved {
			return conflict(m.ID, "built-in namespace", item.dir)
		}
		staged, err := stage(tree, item.entry, reg)
		if err == nil {
			maps.Copy(c.kinds, staged.kinds)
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

func stage(tree regular.Tree, entry Entry, reg contracts.Registry) (loaded, error) {
	result := loaded{entry: entry, files: map[string][]byte{}}
	result.entry.Entry = "/plugins/" + entry.ID + "/index.js"
	result.entry.Locales = []string{}
	if err := result.modules(tree); err != nil {
		return loaded{}, err
	}
	if err := result.locales(tree); err != nil {
		return loaded{}, err
	}
	kinds, err := pluginKinds(tree, entry)
	if err != nil {
		return loaded{}, err
	}
	result.kinds = kinds
	// Recipes may target built-in kinds or this plugin's own.
	known := maps.Clone(reg)
	maps.Copy(known, kinds)
	result.recipes, err = loadRecipes(tree, entry.ID, known)
	if err != nil {
		return loaded{}, err
	}
	return result, nil
}

func pluginKinds(tree regular.Tree, entry Entry) (contracts.Registry, error) {
	if len(entry.Kinds) == 0 {
		return contracts.Registry{}, nil
	}
	sub, err := fs.Sub(tree, entry.ID+"/kinds")
	if err != nil {
		return nil, err
	}
	kinds, err := contracts.NewRegistry(sub)
	if err != nil {
		return nil, fmt.Errorf("kinds: %w", err)
	}
	if len(kinds) != len(entry.Kinds) {
		return nil, fmt.Errorf("kinds: plugin.json declares %d, kinds/ holds %d", len(entry.Kinds), len(kinds))
	}
	for _, name := range entry.Kinds {
		id := entry.ID + "." + name
		v, ok := kinds.Version(id)
		if !ok || v < 1 || kinds[id].Dir != name {
			return nil, fmt.Errorf("kind %s: needs kinds/%s with contract id %s and version >= 1", id, name, id)
		}
	}
	return kinds, nil
}

func (l *loaded) locales(tree regular.Tree) error {
	prefix := l.entry.ID + "/"
	locales, err := fs.ReadDir(tree, prefix+"locales")
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("locales: %w", err)
	}
	for _, e := range locales {
		if !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		locale := strings.TrimSuffix(e.Name(), ".json")
		if !localeName.MatchString(locale) {
			return fmt.Errorf("locale %q: name must match %s", e.Name(), localeName)
		}
		name := prefix + "locales/" + e.Name()
		raw, err := tree.ReadFile(name)
		var dictionary map[string]*string
		if err != nil || json.Unmarshal(raw, &dictionary) != nil || dictionary == nil {
			return fmt.Errorf("locale %s: must be a JSON object of strings", e.Name())
		}
		for _, text := range dictionary {
			if text == nil {
				return fmt.Errorf("locale %s: every translation must be a string", e.Name())
			}
		}
		l.files[name] = raw
		l.entry.Locales = append(l.entry.Locales, locale)
	}
	return nil
}

// modules publishes every JS module at the plugin root. CSP script-src 'self'
// already forbids remote imports, so the host does not parse the bundle.
func (l *loaded) modules(tree regular.Tree) error {
	prefix := l.entry.ID + "/"
	files, err := fs.ReadDir(tree, l.entry.ID)
	if err != nil {
		return fmt.Errorf("read %s: %w", l.entry.ID, err)
	}
	for _, f := range files {
		name := f.Name()
		if !f.Type().IsRegular() || !(strings.HasSuffix(name, ".js") || strings.HasSuffix(name, ".mjs")) {
			continue
		}
		data, err := tree.ReadFile(prefix + name)
		if err != nil {
			return fmt.Errorf("module %s: %w", name, err)
		}
		l.files[prefix+name] = data
	}
	if _, ok := l.files[prefix+"index.js"]; !ok {
		return errors.New("missing index.js")
	}
	return nil
}

func (m Manifest) conflicts() error {
	for section, names := range map[string][]string{"widgets": m.Widgets, "kinds": m.Kinds} {
		seen := map[string]int{}
		for index, name := range names {
			if old, ok := seen[name]; ok {
				location := func(i int) string { return fmt.Sprintf("%s/plugin.json %s[%d]", m.ID, section, i) }
				return conflict(m.ID+"."+name, location(old), location(index))
			}
			seen[name] = index
		}
	}
	return nil
}

// host is what schema.json declares about the host: the JS API version,
// independent of the manifest document's version, and the namespace of
// built-in kinds that no plugin may take.
type host struct {
	API      int    `json:"x-api-version"`
	Reserved string `json:"x-reserved-namespace"`
}

func hostAPI() (host, error) {
	var h host
	raw, err := contracts.Files.ReadFile("plugin/schema.json")
	if err != nil {
		return h, err
	}
	if err = json.Unmarshal(raw, &h); err != nil {
		return h, err
	}
	if h.API < 1 || h.Reserved == "" {
		return h, errors.New("plugin schema: missing x-api-version or x-reserved-namespace")
	}
	return h, nil
}
