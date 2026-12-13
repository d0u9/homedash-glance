package config

import (
	"fmt"
	"maps"
	"net/url"
	"regexp"
	"slices"
	"time"
)

// Connection is an external system's address and credential reference.
type Connection struct {
	BaseURL        string `yaml:"base_url"`
	BearerTokenEnv string `yaml:"bearer_token_env"`
}

// Source is one summary data source. Contract names the kind it serves;
// Pull says how it is acquired.
type Source struct {
	Contract string `yaml:"contract"`
	Pull     *Pull  `yaml:"pull"`
}

// Pull fetches the source on an interval.
type Pull struct {
	Connection string        `yaml:"connection"`
	Path       string        `yaml:"path"`
	Interval   time.Duration `yaml:"interval"`
	Timeout    time.Duration `yaml:"timeout"` // 0: default
}

const (
	defaultPullTimeout = 10 * time.Second
	minPullInterval    = time.Second
)

var (
	sourceIDPattern = regexp.MustCompile(`^[a-z0-9_-]+$`)
	contractPattern = regexp.MustCompile(`^[a-z0-9-]+\.[a-z0-9-]+$`)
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
	if s.Pull == nil {
		errs = append(errs, fmt.Errorf("%s: needs a capability block (pull)", at))
	} else {
		errs = append(errs, c.validatePull(at+".pull", *s.Pull)...)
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
