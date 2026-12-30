package config

import (
	"fmt"
	"maps"
	"net/url"
	"slices"
	"strings"
	"time"
)

// Detail is a resource fetched on request rather than pushed, such as an
// instrument's daily bars. Path holds {key}, the name the browser asks for.
type Detail struct {
	Contract   string        `yaml:"contract"`
	Source     string        `yaml:"source"` // optional: the one source whose items the keys are
	Connection string        `yaml:"connection"`
	Mapping    Mapping       `yaml:"mapping"` // optional
	Path       string        `yaml:"path"`
	Refresh    time.Duration `yaml:"refresh"`   // 0: default
	Timeout    time.Duration `yaml:"timeout"`   // 0: default
	CacheMiB   int           `yaml:"cache_mib"` // 0: default
}

const (
	defaultDetailRefresh = time.Hour
	defaultDetailCache   = 32
	// DetailKey is the placeholder Path replaces with the requested key.
	DetailKey = "{key}"
)

// RefreshOrDefault is how long a response that names no lifetime is kept.
func (d Detail) RefreshOrDefault() time.Duration {
	if d.Refresh == 0 {
		return defaultDetailRefresh
	}
	return d.Refresh
}

// TimeoutOrDefault bounds one upstream request.
func (d Detail) TimeoutOrDefault() time.Duration {
	if d.Timeout == 0 {
		return defaultPullTimeout
	}
	return d.Timeout
}

// CacheBytes is the byte budget of this detail's cache.
func (d Detail) CacheBytes() int {
	if d.CacheMiB == 0 {
		return defaultDetailCache << 20
	}
	return d.CacheMiB << 20
}

func (c Config) validateDetails() []error {
	var errs []error
	type use struct{ contract, source string } // what browsers find a detail by
	byUse := map[use]string{}
	for _, name := range slices.Sorted(maps.Keys(c.Details)) {
		u := use{c.Details[name].Contract, c.Details[name].Source}
		if other, ok := byUse[u]; ok {
			errs = append(errs, fmt.Errorf("details.%s: details.%s already serves %s for the same source", name, other, u.contract))
		}
		byUse[u] = name
		errs = append(errs, c.validateDetail("details."+name, name, c.Details[name])...)
	}
	return errs
}

func (c Config) validateDetail(at, name string, d Detail) []error {
	var errs []error
	if !sourceIDPattern.MatchString(name) {
		errs = append(errs, fmt.Errorf("%s: name must match %s", at, sourceIDPattern))
	}
	if !contractPattern.MatchString(d.Contract) {
		errs = append(errs, fmt.Errorf("%s.contract: required, a contract such as homedash.bars", at))
	}
	if _, ok := c.Sources[d.Source]; d.Source != "" && !ok {
		errs = append(errs, fmt.Errorf("%s.source: unknown source %q", at, d.Source))
	}
	errs = append(errs, c.validateMapping(at, d.Mapping)...)
	if _, ok := c.Connections[d.Connection]; !ok {
		errs = append(errs, fmt.Errorf("%s.connection: unknown connection %q", at, d.Connection))
	}
	if _, err := url.Parse(d.Path); err != nil || strings.Count(d.Path, DetailKey) != 1 {
		errs = append(errs, fmt.Errorf("%s.path: want a URL path holding %s once", at, DetailKey))
	}
	if d.Refresh < 0 || d.Timeout < 0 || d.CacheMiB < 0 {
		errs = append(errs, fmt.Errorf("%s: refresh, timeout and cache_mib must be positive", at))
	}
	return errs
}
