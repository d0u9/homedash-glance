package config

import (
	"cmp"
	"errors"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/jsonptr"
)

// Client holds settings sent to browsers with the snapshot.
type Client struct {
	HiddenDisconnect time.Duration `yaml:"hidden_disconnect"` // 0: default
	Locale           string        `yaml:"locale"`            // BCP 47 tag; empty: the browser's
	UpColor          string        `yaml:"up_color"`          // green or red; empty: green
	// Translations are the deployment's words for names in its data and
	// titles: by locale, then by the text as it is written there.
	Translations map[string]map[string]string `yaml:"translations"`
}

const defaultHiddenDisconnect = 5 * time.Minute

// HiddenDisconnectOrDefault is how long a hidden page stays connected.
func (c Client) HiddenDisconnectOrDefault() time.Duration {
	return cmp.Or(c.HiddenDisconnect, defaultHiddenDisconnect)
}

// Markets names the site that shows an instrument in full.
type Markets struct {
	// URL is where the markets widget links to; empty: it has no links.
	URL string `yaml:"url" json:"url,omitempty"`
}

// validateMarkets lets only a web address through: browsers get it as a
// link, so it holds no credentials, and the widget adds the fragment.
func (c Config) validateMarkets() []error {
	if c.Markets.URL == "" {
		return nil
	}
	u, ok := absoluteURL(c.Markets.URL)
	if !ok || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || strings.Contains(c.Markets.URL, "#") {
		return []error{errors.New("markets.url: want an absolute http or https URL without credentials or a fragment")}
	}
	return nil
}

// Dashboard is a sequence of pages, each one screen of widgets. The
// backend checks structure, references and that each page's widgets fit;
// widget types and options belong to the frontend registry, which reports
// its own errors in place.
type Dashboard struct {
	Title      string           `yaml:"title" json:"title,omitempty"`
	IdleReturn *time.Duration   `yaml:"idle_return" json:"-"` // nil: default; 0: never
	Pages      []Page           `yaml:"pages" json:"pages,omitempty"`
	Routes     map[string]Route `yaml:"routes" json:"routes,omitempty"` // by name, served at /<name>
}

// Route is a dashboard for one kind of screen, such as a TV, served at
// its own path. It shares the sources and the idle return.
type Route struct {
	Pages []Page `yaml:"pages" json:"pages"`
}

// reservedRoutes are first path segments the server already uses.
var reservedRoutes = []string{"api", "assets", "files", "host", "plugins"}

// Page is one screen of widgets, placed in order.
type Page struct {
	Widgets []Widget `yaml:"widgets" json:"widgets"`
}

// Widget is one card on a page.
type Widget struct {
	Type  string `yaml:"type" json:"type,omitempty"`
	Title string `yaml:"title" json:"title,omitempty"`
	Size  string `yaml:"size" json:"size,omitempty"`
	// PhoneOrder is the place on a phone, from 1; 0: after those that have one.
	PhoneOrder int                `yaml:"phone_order" json:"phone_order,omitempty"`
	Options    map[string]any     `yaml:"options" json:"options,omitempty"`
	Bindings   map[string]Binding `yaml:"bindings" json:"bindings,omitempty"`
}

// Binding maps a source field to a widget input. Paths point into the
// source's data after fields.
type Binding struct {
	Source         string           `yaml:"source" json:"source,omitempty"`
	Path           string           `yaml:"path" json:"path,omitempty"`
	ObservedAtPath string           `yaml:"observed_at_path" json:"observed_at_path,omitempty"`
	Transforms     []map[string]any `yaml:"transforms" json:"transforms,omitempty"`
}

const defaultIdleReturn = time.Minute

// IdleReturnOrDefault is how long an idle screen waits before returning
// to the first page; 0 means it never does.
func (d Dashboard) IdleReturnOrDefault() time.Duration {
	if d.IdleReturn == nil {
		return defaultIdleReturn
	}
	return *d.IdleReturn
}

func (c Config) validateDashboard() []error {
	var errs []error
	sizes, err := contracts.WidgetSizes()
	if err != nil {
		return []error{err}
	}
	if c.Dashboard.IdleReturnOrDefault() < 0 {
		errs = append(errs, fmt.Errorf("dashboard.idle_return: must not be negative"))
	}
	errs = append(errs, c.validatePages("dashboard.pages", sizes, c.Dashboard.Pages)...)
	for _, name := range c.Dashboard.RouteNames() {
		at := "dashboard.routes." + name
		if !routeName.MatchString(name) || slices.Contains(reservedRoutes, name) {
			errs = append(errs, fmt.Errorf("%s: want [a-z0-9-]+ other than %v", at, reservedRoutes))
		}
		errs = append(errs, c.validatePages(at+".pages", sizes, c.Dashboard.Routes[name].Pages)...)
	}
	if c.Client.HiddenDisconnect < 0 {
		errs = append(errs, fmt.Errorf("client.hidden_disconnect: must be positive"))
	}
	return errs
}

var routeName = regexp.MustCompile(`^[a-z0-9-]+$`)

// RouteNames are the configured routes, sorted.
func (d Dashboard) RouteNames() []string {
	return slices.Sorted(maps.Keys(d.Routes))
}

func (c Config) validatePages(at string, sizes contracts.PageCells, pages []Page) []error {
	var errs []error
	for p, page := range pages {
		at := fmt.Sprintf("%s[%d]", at, p)
		if used := PageUse(sizes, page); used > sizes.Capacity() {
			errs = append(errs, fmt.Errorf("%s: widgets take %d cells, a page holds %d", at, used, sizes.Capacity()))
		}
		for i, w := range page.Widgets {
			errs = append(errs, c.validateWidget(fmt.Sprintf("%s.widgets[%d]", at, i), sizes, w)...)
		}
	}
	return errs
}

// PageUse is the cells a page's widgets take. Placing widgets in order,
// each in the first free block of its size, succeeds exactly when this is
// at most the page's capacity (testdata/page-fit/vectors.json).
func PageUse(sizes contracts.PageCells, page Page) int {
	used := 0
	for _, w := range page.Widgets {
		used += sizes.Cells(w.Size)
	}
	return used
}

func (c Config) validateWidget(at string, sizes contracts.PageCells, w Widget) []error {
	var errs []error
	if w.Type == "" {
		errs = append(errs, fmt.Errorf("%s.type: required", at))
	}
	if sizes.Cells(w.Size) == 0 {
		errs = append(errs, fmt.Errorf("%s.size: want one of %v", at, slices.Sorted(maps.Keys(sizes.Shapes))))
	}
	for _, name := range slices.Sorted(maps.Keys(w.Bindings)) {
		errs = append(errs, c.validateBinding(at+".bindings."+name, w.Bindings[name])...)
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
// source's and detail's kind, the markets site and the dashboard, never
// connections, producers' addresses or credentials.
type Public struct {
	Client    PublicClient            `json:"client"`
	Sources   map[string]PublicSource `json:"sources"`
	Details   map[string]PublicDetail `json:"details,omitempty"`
	Markets   Markets                 `json:"markets,omitzero"`
	Dashboard PublicDashboard         `json:"dashboard"`
}

// PublicDashboard is the dashboard with its idle return in seconds.
type PublicDashboard struct {
	Dashboard
	IdleReturn int `json:"idle_return"` // seconds; 0: never
}

// PublicSource is what a browser may know about a source: its kind.
type PublicSource struct {
	Contract string `json:"contract"`
}

// PublicDetail is what a browser may know about a detail: its kind, the one
// source whose items it is for, if it names one, and how long an open page uses
// one before it asks again.
type PublicDetail struct {
	Contract string  `json:"contract"`
	Source   string  `json:"source,omitempty"`
	Refresh  float64 `json:"refresh"` // seconds
}

// PublicClient carries client settings in protocol units.
type PublicClient struct {
	HiddenDisconnect int    `json:"hidden_disconnect"` // seconds
	Locale           string `json:"locale,omitempty"`
	UpColor          string `json:"up_color,omitempty"`

	Translations map[string]map[string]string `json:"translations,omitempty"`
}

// Public returns the browser-facing configuration with defaults applied.
func (c Config) Public() Public {
	d := PublicDashboard{Dashboard: c.Dashboard, IdleReturn: int(c.Dashboard.IdleReturnOrDefault() / time.Second)}
	sources := make(map[string]PublicSource, len(c.Sources))
	for id, s := range c.Sources {
		sources[id] = PublicSource{Contract: s.Contract}
	}
	details := make(map[string]PublicDetail, len(c.Details))
	for name, d := range c.Details {
		details[name] = PublicDetail{Contract: d.Contract, Source: d.Source, Refresh: d.RefreshOrDefault().Seconds()}
	}
	return Public{
		Client: PublicClient{
			HiddenDisconnect: int(c.Client.HiddenDisconnectOrDefault() / time.Second),
			Locale:           c.Client.Locale,
			UpColor:          c.Client.UpColor,
			Translations:     c.Client.Translations,
		},
		Sources:   sources,
		Details:   details,
		Markets:   c.Markets,
		Dashboard: d,
	}
}
