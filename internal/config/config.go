// Package config parses and validates the configuration file.
package config

import (
	"bytes"
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"math"
	"net"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"go.yaml.in/yaml/v4"

	"github.com/d0u9/homedash-glance/contracts"
)

// Config is what the user wrote. Nothing writes into it after Load.
type Config struct {
	Version     int                   `yaml:"version"`
	Server      Server                `yaml:"server"`
	Log         Log                   `yaml:"log"`
	Connections map[string]Connection `yaml:"connections"`
	Sources     map[string]Source     `yaml:"sources"`
	Details     map[string]Detail     `yaml:"details"`
	// MappingsDir holds the sources' jq mappings. A relative path is
	// relative to the configuration file.
	MappingsDir string `yaml:"mappings_dir"`
	// AssetsDir holds files the browser may read (floor plan images) and
	// file sources (layouts). A relative path is relative to the
	// configuration file. The program never writes it.
	AssetsDir string `yaml:"assets_dir"`
	// PluginsDir contains trusted modules, resolved relative to the config file.
	PluginsDir string    `yaml:"plugins_dir"`
	Client     Client    `yaml:"client"`
	Markets    Markets   `yaml:"markets"`
	Dashboard  Dashboard `yaml:"dashboard"`
}

// Server holds the listening and request-check settings.
type Server struct {
	Listen       string        `yaml:"listen"`
	AllowedHosts []string      `yaml:"allowed_hosts"`
	Heartbeat    time.Duration `yaml:"heartbeat"`     // 0 means the default
	CallbackBase string        `yaml:"callback_base"` // how producers reach this server
	MaxClients   int           `yaml:"max_clients"`   // 0 means the default
	// MemoryLimitMiB is the soft limit given to the Go runtime; 0 means the default.
	MemoryLimitMiB int `yaml:"memory_limit_mib"`
}

// LogJSON is the Format that writes one JSON object per line.
const LogJSON = "json"

// Log is what the program logs to standard error, and how.
type Log struct {
	Level  slog.Level `yaml:"level"`  // empty: info
	Format string     `yaml:"format"` // text or json; empty: text
}

// localePattern accepts BCP 47 language tags. Which locales have
// catalogs is the frontend's registry, which falls back to English.
var localePattern = regexp.MustCompile(`^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$`)

// defaultHeartbeat is the SSE heartbeat period when none is written.
const defaultHeartbeat = 15 * time.Second

const (
	defaultMaxClients  = 50
	defaultMemoryLimit = 300
)

// ClientLimit is how many browsers may hold an event stream at once.
func (s Server) ClientLimit() int {
	return cmp.Or(s.MaxClients, defaultMaxClients)
}

// MemoryLimitBytes is the soft memory limit of the whole process.
func (s Server) MemoryLimitBytes() int64 {
	return int64(cmp.Or(s.MemoryLimitMiB, defaultMemoryLimit)) << 20
}

// HeartbeatInterval is the configured heartbeat, or the default.
func (s Server) HeartbeatInterval() time.Duration {
	if s.Heartbeat == 0 {
		return defaultHeartbeat
	}
	return s.Heartbeat
}

// Load reads, decodes and validates the file at path. Unknown keys are errors.
func Load(path string) (Config, error) {
	reg, err := contracts.NewRegistry(contracts.Files)
	if err != nil {
		return Config{}, err
	}
	return LoadWithRegistry(path, reg)
}

func LoadWithRegistry(path string, reg contracts.Registry) (Config, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return Config{}, err
	}
	dec := yaml.NewDecoder(bytes.NewReader(raw))
	dec.KnownFields(true)
	var c Config
	if err := dec.Decode(&c); err != nil {
		return Config{}, fmt.Errorf("%s: %w", path, err)
	}
	if err := c.Validate(); err != nil {
		return Config{}, fmt.Errorf("%s: %w", path, err)
	}
	var doc map[string]any
	if err := yaml.Unmarshal(raw, &doc); err != nil {
		return Config{}, err
	}
	value, err := json.Marshal(doc)
	if err != nil {
		return Config{}, err
	}
	if err = reg.Validate("homedash.config", value); err != nil {
		return Config{}, fmt.Errorf("%s: %w", path, err)
	}
	return c, nil
}

// ValidateKinds reports every source whose contract is not a known kind.
// The known kinds are the build's plus the loaded plugins', which exist
// only after plugins_dir is read; the caller passes them in.
func (c Config) ValidateKinds(known func(kind string) bool) error {
	var errs []error
	for _, id := range slices.Sorted(maps.Keys(c.Sources)) {
		if kind := c.Sources[id].Contract; !known(kind) {
			errs = append(errs, fmt.Errorf("sources.%s.contract: %s is not a kind this build or its plugins implement", id, kind))
		}
	}
	return errors.Join(errs...)
}

// Validate reports every problem in c. It is the only owner of
// "what is wrong with this configuration".
func (c Config) Validate() error {
	var errs []error
	if c.PluginsDir != "" && (strings.TrimSpace(c.PluginsDir) == "" || strings.ContainsRune(c.PluginsDir, 0)) {
		errs = append(errs, errors.New("plugins_dir: invalid directory"))
	}
	if c.Version != 1 {
		errs = append(errs, fmt.Errorf("version: must be 1, got %d", c.Version))
	}
	if c.Server.Listen == "" {
		errs = append(errs, errors.New("server.listen: required"))
	} else if _, port, err := net.SplitHostPort(c.Server.Listen); err != nil {
		errs = append(errs, fmt.Errorf("server.listen: %w", err))
	} else if n, err := strconv.ParseInt(port, 10, 32); errors.Is(err, strconv.ErrRange) || n < 0 || n > math.MaxUint16 {
		errs = append(errs, errors.New("server.listen: port outside 0-65535"))
	}
	if len(c.Server.AllowedHosts) == 0 {
		errs = append(errs, errors.New("server.allowed_hosts: required"))
	}
	for i, h := range c.Server.AllowedHosts {
		if h == "" {
			errs = append(errs, fmt.Errorf("server.allowed_hosts[%d]: empty", i))
		}
	}
	if c.Server.Heartbeat < 0 {
		errs = append(errs, errors.New("server.heartbeat: must be positive"))
	}
	if c.Server.CallbackBase != "" {
		if _, ok := absoluteURL(c.Server.CallbackBase); !ok {
			errs = append(errs, errors.New("server.callback_base: want an absolute URL"))
		}
	}
	if l := c.Client.Locale; l != "" && !localePattern.MatchString(l) {
		errs = append(errs, fmt.Errorf("client.locale: want a BCP 47 tag such as en or zh-CN, got %q", l))
	}
	for _, l := range slices.Sorted(maps.Keys(c.Client.Translations)) {
		if !localePattern.MatchString(l) {
			errs = append(errs, fmt.Errorf("client.translations: want a BCP 47 tag such as en or zh-CN, got %q", l))
		}
	}
	errs = append(errs, c.validateLimits()...)
	errs = append(errs, c.validateConnections()...)
	errs = append(errs, c.validateSources()...)
	errs = append(errs, c.validateDetails()...)
	errs = append(errs, c.validateMarkets()...)
	errs = append(errs, c.validateDashboard()...)
	return errors.Join(errs...)
}

// validateLimits checks the client and memory limits. Detail caches that
// may fill the memory limit on their own would leave the garbage collector
// running all the time, so they are refused.
func (c Config) validateLimits() []error {
	var errs []error
	if c.Server.MaxClients < 0 {
		errs = append(errs, errors.New("server.max_clients: must be positive"))
	}
	if c.Server.MemoryLimitMiB < 0 {
		return append(errs, errors.New("server.memory_limit_mib: must be positive"))
	}
	var caches int64
	for _, d := range c.Details {
		caches += int64(d.CacheBytes())
	}
	if limit := c.Server.MemoryLimitBytes(); caches >= limit {
		errs = append(errs, fmt.Errorf("server.memory_limit_mib: %d MiB must exceed the detail caches' total of %d MiB", limit>>20, caches>>20))
	}
	return errs
}
