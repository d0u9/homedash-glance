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

// Source is one summary data source. Exactly one capability block says
// how it is acquired.
type Source struct {
	Pull   *Pull          `yaml:"pull"`
	WebSub *WebSub        `yaml:"websub"`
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

// WebSub subscribes to an n8n topic. Paths resolve against the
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
	minLease      = time.Minute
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
	switch {
	case s.Pull == nil && s.WebSub == nil:
		errs = append(errs, fmt.Errorf("%s: needs a capability block (pull or websub)", at))
	case s.Pull != nil && s.WebSub != nil:
		errs = append(errs, fmt.Errorf("%s: pull and websub are exclusive; websub already reads the topic", at))
	case s.Pull != nil:
		errs = append(errs, c.validatePull(at+".pull", *s.Pull)...)
	default:
		errs = append(errs, c.validateWebSub(at+".websub", *s.WebSub)...)
		if s.TTL == nil {
			errs = append(errs, fmt.Errorf("%s.ttl: required for websub (n8n's max_silence)", at))
		}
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
	if w.Lease != 0 && w.Lease < minLease {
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
