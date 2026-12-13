package config

import (
	"fmt"
	"maps"
	"net/url"
	"regexp"
	"slices"
	"time"

	"go.yaml.in/yaml/v4"

	"github.com/d0u9/homedash-glance/internal/jsonptr"
)

// Connection is an external system's address and credential reference.
type Connection struct {
	BaseURL        string `yaml:"base_url"`
	BearerTokenEnv string `yaml:"bearer_token_env"`
}

// Source is one summary data source. Capability blocks say how it is
// acquired; only pull exists so far.
type Source struct {
	Pull   *Pull          `yaml:"pull"`
	TTL    *time.Duration `yaml:"ttl"` // nil: default; written 0 is an error
	Fields Fields         `yaml:"fields"`
}

// Pull fetches the source on an interval.
type Pull struct {
	Connection string        `yaml:"connection"`
	Path       string        `yaml:"path"`
	Interval   time.Duration `yaml:"interval"`
	Timeout    time.Duration `yaml:"timeout"` // 0: default
}

// Fields is either `all` or a map from output name to JSON Pointer.
type Fields struct {
	All bool
	Map map[string]string
}

// UnmarshalYAML accepts the scalar `all` or a mapping.
func (f *Fields) UnmarshalYAML(node *yaml.Node) error {
	if node.Kind == yaml.ScalarNode {
		if node.Value != "all" {
			return fmt.Errorf("line %d: fields: want `all` or a mapping, got %q", node.Line, node.Value)
		}
		f.All = true
		return nil
	}
	return node.Decode(&f.Map)
}

const (
	defaultPullTimeout = 10 * time.Second
	minPullInterval    = time.Second
	pullTTLFactor      = 3
)

var sourceIDPattern = regexp.MustCompile(`^[a-z0-9_-]+$`)

// TimeoutOrDefault is the pull timeout, or the default.
func (p Pull) TimeoutOrDefault() time.Duration {
	if p.Timeout == 0 {
		return defaultPullTimeout
	}
	return p.Timeout
}

// EffectiveTTL is the written TTL, or 3 × interval for pull sources.
// 0 means the data never expires.
func (s Source) EffectiveTTL() time.Duration {
	if s.TTL != nil {
		return *s.TTL
	}
	if s.Pull != nil {
		return pullTTLFactor * s.Pull.Interval
	}
	return 0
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
	if s.Pull == nil {
		errs = append(errs, fmt.Errorf("%s: needs a capability block (pull)", at))
	} else {
		errs = append(errs, c.validatePull(at+".pull", *s.Pull)...)
	}
	if s.TTL != nil && *s.TTL <= 0 {
		errs = append(errs, fmt.Errorf("%s.ttl: must be positive; omit it for never", at))
	}
	if !s.Fields.All && len(s.Fields.Map) == 0 {
		errs = append(errs, fmt.Errorf("%s.fields: required (`all` or a mapping)", at))
	}
	for _, name := range slices.Sorted(maps.Keys(s.Fields.Map)) {
		if _, err := jsonptr.Parse(s.Fields.Map[name]); err != nil {
			errs = append(errs, fmt.Errorf("%s.fields.%s: %w", at, name, err))
		}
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
