package config

import (
	"fmt"
	"maps"
	"net/url"
	"regexp"
	"slices"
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
	// Mapping is a jq file in mappings_dir that turns the producer's
	// format into the envelope; empty means the producer speaks the kind.
	Mapping string `yaml:"mapping"`
}

// Pull fetches the source on an interval.
type Pull struct {
	Connection string        `yaml:"connection"`
	Path       string        `yaml:"path"`
	Interval   time.Duration `yaml:"interval"`
	Timeout    time.Duration `yaml:"timeout"` // 0: default
}

// WebSub subscribes to a producer's topic. Paths resolve against the
// connection's base_url.
type WebSub struct {
	Connection string        `yaml:"connection"`
	Hub        string        `yaml:"hub"`
	Topic      string        `yaml:"topic"`
	Lease      time.Duration `yaml:"lease"`  // 0: default
	Resync     time.Duration `yaml:"resync"` // 0: default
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
	mappingPattern  = regexp.MustCompile(`^[a-z0-9_-]+\.jq$`)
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
		u, err := url.Parse(conn.BaseURL)
		if err != nil || !u.IsAbs() || u.Host == "" {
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
	if s.Mapping != "" && !mappingPattern.MatchString(s.Mapping) {
		errs = append(errs, fmt.Errorf("%s.mapping: must be a file name in mappings_dir matching %s", at, mappingPattern))
	}
	if s.Mapping != "" && c.MappingsDir == "" {
		errs = append(errs, fmt.Errorf("%s.mapping: needs mappings_dir", at))
	}
	switch {
	case s.Pull == nil && s.WebSub == nil:
		errs = append(errs, fmt.Errorf("%s: needs a capability block (pull or websub)", at))
	case s.Pull != nil && s.WebSub != nil:
		errs = append(errs, fmt.Errorf("%s: pull and websub are exclusive; websub already reads the topic", at))
	case s.Pull != nil:
		errs = append(errs, c.validatePull(at+".pull", *s.Pull)...)
	default:
		errs = append(errs, c.validateWebSub(at+".websub", *s.WebSub)...)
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
	for _, f := range []struct{ name, v string }{{"hub", w.Hub}, {"topic", w.Topic}} {
		if _, err := url.Parse(f.v); err != nil || f.v == "" {
			errs = append(errs, fmt.Errorf("%s.%s: want a URL path", at, f.name))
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
