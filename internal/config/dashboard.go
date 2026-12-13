package config

import (
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/d0u9/homedash-glance/internal/jsonptr"
)

// Client holds settings sent to browsers with the snapshot.
type Client struct {
	HiddenDisconnect time.Duration `yaml:"hidden_disconnect"` // 0: default
	Locale           string        `yaml:"locale"`            // BCP 47 tag; empty: English
}

const defaultHiddenDisconnect = 5 * time.Minute

// HiddenDisconnectOrDefault is how long a hidden page stays connected.
func (c Client) HiddenDisconnectOrDefault() time.Duration {
	if c.HiddenDisconnect == 0 {
		return defaultHiddenDisconnect
	}
	return c.HiddenDisconnect
}

// Dashboard is the single page's widget layout. The backend checks
// structure and references; widget types and options belong to the
// frontend registry, which reports its own errors in place.
type Dashboard struct {
	Title   string   `yaml:"title" json:"title,omitempty"`
	Columns int      `yaml:"columns" json:"columns,omitempty"` // 0: default
	Widgets []Widget `yaml:"widgets" json:"widgets,omitempty"`
}

// Widget is one card on the dashboard.
type Widget struct {
	Type     string             `yaml:"type" json:"type,omitempty"`
	Title    string             `yaml:"title" json:"title,omitempty"`
	Width    int                `yaml:"width" json:"width,omitempty"` // 0: one column
	Options  map[string]any     `yaml:"options" json:"options,omitempty"`
	Bindings map[string]Binding `yaml:"bindings" json:"bindings,omitempty"`
	Open     *Open              `yaml:"open" json:"open,omitempty"`
}

// Binding maps a source field to a widget input. Paths point into the
// source's data.
type Binding struct {
	Source         string           `yaml:"source" json:"source,omitempty"`
	Path           string           `yaml:"path" json:"path,omitempty"`
	ObservedAtPath string           `yaml:"observed_at_path" json:"observed_at_path,omitempty"`
	Transforms     []map[string]any `yaml:"transforms" json:"transforms,omitempty"`
}

// Open names the view a click opens. The frontend checks the view name.
type Open struct {
	View string `yaml:"view" json:"view,omitempty"`
	Key  string `yaml:"key" json:"key,omitempty"`
}

const defaultColumns = 12

// ColumnsOrDefault is the grid width, or the default.
func (d Dashboard) ColumnsOrDefault() int {
	if d.Columns == 0 {
		return defaultColumns
	}
	return d.Columns
}

func (c Config) validateDashboard() []error {
	var errs []error
	d := c.Dashboard
	if d.Columns < 0 {
		errs = append(errs, fmt.Errorf("dashboard.columns: must be positive"))
	}
	for i, w := range d.Widgets {
		at := fmt.Sprintf("dashboard.widgets[%d]", i)
		if w.Type == "" {
			errs = append(errs, fmt.Errorf("%s.type: required", at))
		}
		if w.Width < 0 || w.Width > d.ColumnsOrDefault() {
			errs = append(errs, fmt.Errorf("%s.width: must be between 1 and %d", at, d.ColumnsOrDefault()))
		}
		for _, name := range slices.Sorted(maps.Keys(w.Bindings)) {
			errs = append(errs, c.validateBinding(at+".bindings."+name, w.Bindings[name])...)
		}
	}
	if c.Client.HiddenDisconnect < 0 {
		errs = append(errs, fmt.Errorf("client.hidden_disconnect: must be positive"))
	}
	return errs
}

// validateBinding owns the binding → source reference.
func (c Config) validateBinding(at string, b Binding) []error {
	var errs []error
	if _, ok := c.Sources[b.Source]; !ok {
		errs = append(errs, fmt.Errorf("%s.source: unknown source %q", at, b.Source))
	}
	for _, f := range []struct{ name, ptr string }{{"path", b.Path}, {"observed_at_path", b.ObservedAtPath}} {
		if _, err := jsonptr.Parse(f.ptr); err != nil {
			errs = append(errs, fmt.Errorf("%s.%s: %w", at, f.name, err))
		}
	}
	return errs
}

// Public is the configuration browsers receive: client settings, each
// source's kind and the dashboard, never connections, addresses or
// credentials.
type Public struct {
	Client    PublicClient            `json:"client"`
	Sources   map[string]PublicSource `json:"sources"`
	Dashboard Dashboard               `json:"dashboard"`
}

// PublicSource is what a browser may know about a source: its kind.
type PublicSource struct {
	Contract string `json:"contract"`
}

// PublicClient carries client settings in protocol units.
type PublicClient struct {
	HiddenDisconnect int    `json:"hidden_disconnect"` // seconds
	Locale           string `json:"locale,omitempty"`
}

// Public returns the browser-facing configuration with defaults applied.
func (c Config) Public() Public {
	d := c.Dashboard
	d.Columns = d.ColumnsOrDefault()
	sources := make(map[string]PublicSource, len(c.Sources))
	for id, s := range c.Sources {
		sources[id] = PublicSource{Contract: s.Contract}
	}
	return Public{
		Client:    PublicClient{HiddenDisconnect: int(c.Client.HiddenDisconnectOrDefault() / time.Second), Locale: c.Client.Locale},
		Sources:   sources,
		Dashboard: d,
	}
}
