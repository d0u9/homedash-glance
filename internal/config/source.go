package config

import (
	"fmt"
	"maps"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/d0u9/homedash-glance/contracts"
)

// Connection is an external system's address and credential reference.
type Connection struct {
	BaseURL        string `yaml:"base_url"`
	BearerTokenEnv string `yaml:"bearer_token_env"`
}

// Source is one summary data source. Contract names the kind it serves;
// exactly one capability block says how it is acquired.
type Source struct {
	Contract string  `yaml:"contract"`
	Pull     *Pull   `yaml:"pull"`
	WebSub   *WebSub `yaml:"websub"`
	File     *File   `yaml:"file"`
	// Mapping names a local jq file or a plugin recipe that turns the producer's
	// format into the envelope; empty means the producer speaks the kind.
	Mapping Mapping `yaml:"mapping"`
}

// Pull fetches the source on an interval.
type Pull struct {
	Connection string        `yaml:"connection"`
	Path       string        `yaml:"path"`
	Interval   time.Duration `yaml:"interval"`
	Timeout    time.Duration `yaml:"timeout"` // 0: default
}

// File reads a file in assets_dir, such as a layout an editor exported,
// and checks it again every interval.
type File struct {
	Name     string        `yaml:"name"`
	Interval time.Duration `yaml:"interval"` // 0: default
}

const (
	defaultFileInterval = 30 * time.Second
	fileReadTimeout     = 5 * time.Second
)

// Timeout bounds one read of the file.
func (File) Timeout() time.Duration { return fileReadTimeout }

// IntervalOrDefault is the check period, or the default.
func (f File) IntervalOrDefault() time.Duration {
	if f.Interval == 0 {
		return defaultFileInterval
	}
	return f.Interval
}

// WebSub subscribes to a producer's topic, or to several that the source's
// mapping combines. Paths resolve against the connection's base_url.
type WebSub struct {
	Connection string `yaml:"connection"`
	Hub        string `yaml:"hub"`
	Topic      string `yaml:"topic"`
	// Topics are several topics, by name, for the source's mapping to combine
	// (contracts/topics). The schema admits one of Topic and Topics.
	Topics map[string]string `yaml:"topics"`
	Lease  time.Duration     `yaml:"lease"`  // 0: default
	Resync time.Duration     `yaml:"resync"` // 0: default
}

const (
	defaultLease  = 10 * time.Minute
	defaultResync = time.Hour
)

// LeaseOrDefault is the requested lease, or the default.
func (w WebSub) LeaseOrDefault() time.Duration {
	if w.Lease == 0 {
		return defaultLease
	}
	return w.Lease
}

// ResyncOrDefault is the fallback GET period, or the default.
func (w WebSub) ResyncOrDefault() time.Duration {
	if w.Resync == 0 {
		return defaultResync
	}
	return w.Resync
}

const (
	defaultPullTimeout = 10 * time.Second
	minPullInterval    = time.Second
)

var (
	sourceIDPattern = regexp.MustCompile(`^[a-z0-9_-]+$`)
	contractPattern = regexp.MustCompile(`^[a-z0-9-]+\.[a-z0-9-]+$`)
	recipeOwner     = regexp.MustCompile(`^[a-z0-9-]+$`)
	mappingPattern  = regexp.MustCompile(`^[a-z0-9_-]+\.jq$`)
	fileNamePattern = regexp.MustCompile(`^[A-Za-z0-9_-][A-Za-z0-9._-]*$`)
)

// TimeoutOrDefault is the pull timeout, or the default.
func (p Pull) TimeoutOrDefault() time.Duration {
	if p.Timeout == 0 {
		return defaultPullTimeout
	}
	return p.Timeout
}

func (c Config) validateConnections() []error {
	var errs []error
	for _, name := range slices.Sorted(maps.Keys(c.Connections)) {
		conn := c.Connections[name]
		if _, ok := absoluteURL(conn.BaseURL); !ok {
			errs = append(errs, fmt.Errorf("connections.%s.base_url: want an absolute URL", name))
		}
	}
	return errs
}

func (c Config) validateSources() []error {
	var errs []error
	for _, id := range slices.Sorted(maps.Keys(c.Sources)) {
		errs = append(errs, c.validateSource(id, c.Sources[id])...)
	}
	return errs
}

func (c Config) validateSource(id string, s Source) []error {
	var errs []error
	at := "sources." + id
	if !sourceIDPattern.MatchString(id) {
		errs = append(errs, fmt.Errorf("%s: id must match %s", at, sourceIDPattern))
	}
	if !contractPattern.MatchString(s.Contract) {
		errs = append(errs, fmt.Errorf("%s.contract: required, a kind such as homedash.weather", at))
	}
	errs = append(errs, c.validateMapping(at, s.Mapping)...)
	if s.Mapping != "" && s.File != nil {
		errs = append(errs, fmt.Errorf("%s.mapping: a file source holds the kind's data already; it takes no mapping", at))
	}
	return append(errs, c.validateCapability(at, s)...)
}

// validateCapability checks that exactly one of pull, websub and file is
// set, and checks it.
func (c Config) validateCapability(at string, s Source) []error {
	n := 0
	for _, set := range []bool{s.Pull != nil, s.WebSub != nil, s.File != nil} {
		if set {
			n++
		}
	}
	switch {
	case n == 0:
		return []error{fmt.Errorf("%s: needs a capability block (pull, websub or file)", at)}
	case n > 1:
		return []error{fmt.Errorf("%s: pull, websub and file are exclusive", at)}
	case s.Pull != nil:
		return c.validatePull(at+".pull", *s.Pull)
	case s.WebSub != nil:
		return c.validateWebSub(at+".websub", *s.WebSub)
	default:
		return c.validateFile(at+".file", *s.File)
	}
}

func (c Config) validateFile(at string, f File) []error {
	var errs []error
	if !fileNamePattern.MatchString(f.Name) {
		errs = append(errs, fmt.Errorf("%s.name: must be a file name in assets_dir matching %s", at, fileNamePattern))
	}
	if c.AssetsDir == "" {
		errs = append(errs, fmt.Errorf("%s: needs assets_dir", at))
	}
	if f.Interval != 0 && f.Interval < minPullInterval {
		errs = append(errs, fmt.Errorf("%s.interval: at least %v", at, minPullInterval))
	}
	return errs
}

func (c Config) validatePull(at string, p Pull) []error {
	var errs []error
	if _, ok := c.Connections[p.Connection]; !ok {
		errs = append(errs, fmt.Errorf("%s.connection: unknown connection %q", at, p.Connection))
	}
	if _, err := url.Parse(p.Path); err != nil || p.Path == "" {
		errs = append(errs, fmt.Errorf("%s.path: want a URL path", at))
	}
	if p.Interval < minPullInterval {
		errs = append(errs, fmt.Errorf("%s.interval: at least %v", at, minPullInterval))
	}
	if p.Timeout < 0 {
		errs = append(errs, fmt.Errorf("%s.timeout: must be positive", at))
	}
	return errs
}

func (c Config) validateWebSub(at string, w WebSub) []error {
	var errs []error
	if _, ok := c.Connections[w.Connection]; !ok {
		errs = append(errs, fmt.Errorf("%s.connection: unknown connection %q", at, w.Connection))
	}
	paths := map[string]string{"hub": w.Hub}
	switch {
	case w.Topic != "":
		paths["topic"] = w.Topic
	case w.Topics == nil:
		errs = append(errs, fmt.Errorf("%s: needs topic or topics", at))
	}
	names := make(map[string]string, len(w.Topics)) // by resolved URL
	for _, name := range slices.Sorted(maps.Keys(w.Topics)) {
		paths["topics."+name] = w.Topics[name]
		topic, err := ResolveURL(c.Connections[w.Connection].BaseURL, w.Topics[name])
		if err != nil || w.Topics[name] == "" {
			continue // reported below
		}
		if first, ok := names[topic]; ok {
			errs = append(errs, fmt.Errorf("%s.topics.%s: the same topic as %s", at, name, first))
		} else {
			names[topic] = name
		}
	}
	for _, name := range slices.Sorted(maps.Keys(paths)) {
		if _, err := url.Parse(paths[name]); err != nil || paths[name] == "" {
			errs = append(errs, fmt.Errorf("%s.%s: want a URL path", at, name))
		}
	}
	if bounds, err := contracts.WebSubLease(); err != nil {
		errs = append(errs, err)
	} else if minLease := time.Duration(bounds.Minimum) * time.Second; w.Lease != 0 && w.Lease < minLease {
		errs = append(errs, fmt.Errorf("%s.lease: at least %v", at, minLease))
	}
	if w.Resync < 0 {
		errs = append(errs, fmt.Errorf("%s.resync: must be positive", at))
	}
	if c.Server.CallbackBase == "" {
		errs = append(errs, fmt.Errorf("%s: server.callback_base is required for websub", at))
	}
	return errs
}

// absoluteURL parses an address and reports whether it has a scheme and a host.
func absoluteURL(raw string) (*url.URL, bool) {
	u, err := url.Parse(raw)
	return u, err == nil && u.IsAbs() && u.Host != ""
}

// ResolveURL joins a path (with optional query) onto a base URL.
func ResolveURL(base, path string) (string, error) {
	b, err := url.Parse(base)
	if err != nil {
		return "", err
	}
	p, err := url.Parse(path)
	if err != nil {
		return "", err
	}
	return b.ResolveReference(p).String(), nil
}

// Mapping names a jq file that turns a producer's format into a contract's:
// a file in mappings_dir, or plugin/file for a plugin's recipe. Empty: none.
type Mapping string

// RecipeOwner resolves the optional plugin namespace of a mapping.
func (m Mapping) RecipeOwner() (owner, name string, qualified bool) {
	owner, name, qualified = strings.Cut(string(m), "/")
	if !qualified {
		return "", string(m), false
	}
	return
}

// validateMapping checks the mapping of a source or a detail.
func (c Config) validateMapping(at string, m Mapping) []error {
	if m == "" {
		return nil
	}
	var errs []error
	owner, name, qualified := m.RecipeOwner()
	if !mappingPattern.MatchString(name) || qualified && !recipeOwner.MatchString(owner) {
		errs = append(errs, fmt.Errorf("%s.mapping: must be a file name or plugin/file matching %s", at, mappingPattern))
	}
	if qualified && c.PluginsDir == "" {
		errs = append(errs, fmt.Errorf("%s.mapping: needs plugins_dir", at))
	}
	if !qualified && c.MappingsDir == "" {
		errs = append(errs, fmt.Errorf("%s.mapping: needs mappings_dir", at))
	}
	return errs
}
