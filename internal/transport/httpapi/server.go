// Package httpapi serves the browser-facing HTTP interface.
package httpapi

import (
	"errors"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
	"github.com/d0u9/homedash-glance/internal/plugin"
)

// Server timeouts. SSE handlers will lift the write timeout per stream
// with http.ResponseController (architecture §10).
const (
	readHeaderTimeout = 5 * time.Second
	readTimeout       = 10 * time.Second
	writeTimeout      = 10 * time.Second
	idleTimeout       = 60 * time.Second
)

// Options are the settings the HTTP layer needs.
type Options struct {
	Plugins      plugin.Catalog
	Listen       string
	AllowedHosts []string
	Heartbeat    time.Duration
	MaxClients   int // event streams open at once; further ones get 503
	BuildID      string
	PublicConfig any // sent in every snapshot; holds no secrets
	Static       fs.FS
	Routes       []string                  // dashboard routes, served the legacy page at /<name>
	Assets       fs.FS                     // assets_dir, served read-only at /files/; nil when none
	WebSub       map[string]WebSubCallback // by CallbackPath
	Details      *data.Details             // detail resources, fetched on request
	Log          *slog.Logger              // nil: silent
}

type api struct {
	svc  *data.Service
	opts Options
}

// New builds the HTTP server. It does not start listening.
func New(svc *data.Service, opts Options) *http.Server {
	if opts.Log == nil {
		opts.Log = slog.New(slog.DiscardHandler)
	}
	a := &api{svc: svc, opts: opts}
	mux := http.NewServeMux()
	mux.Handle("/", cacheHeaders(http.FileServerFS(opts.Static)))
	for _, name := range opts.Routes {
		mux.Handle("GET /"+name, cacheHeaders(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.ServeFileFS(w, r, opts.Static, legacyPage)
		})))
	}
	mux.HandleFunc("GET /api/v1/events", limitStreams(opts.MaxClients, a.events))
	mux.HandleFunc("GET /api/v1/status", a.status)
	mux.HandleFunc("GET /api/v1/plugins", a.listPlugins)
	mux.HandleFunc("GET /api/v1/details/{name}/{key}", a.details)
	for _, route := range []string{CallbackPath("{source}", ""), CallbackPath("{source}", "{input}")} {
		mux.HandleFunc("GET "+route, a.webSub)
		mux.HandleFunc("POST "+route, a.webSub)
	}
	mux.HandleFunc("/api/", a.notFoundJSON)

	return &http.Server{
		Addr:              opts.Listen,
		Handler:           hostCheck(opts.AllowedHosts, securityHeaders(a.publicFiles(mux), opts.Static)),
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      writeTimeout,
		IdleTimeout:       idleTimeout,
		ErrorLog:          slog.NewLogLogger(opts.Log.Handler(), slog.LevelWarn),
	}
}

// notFoundJSON answers unmatched /api/ paths so they never fall back to
// the frontend page.
func (a *api) notFoundJSON(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusNotFound)
	_, err := w.Write([]byte(`{"error":"not_found"}`))
	a.delivered(err)
}

// delivered notes a response that could not be written in full. The client
// went away, so there is no one to tell. A network error is logged without
// the client's address.
func (a *api) delivered(err error) {
	if op, ok := errors.AsType[*net.OpError](err); ok {
		err = op.Err
	}
	if err != nil {
		a.opts.Log.Debug("response not delivered", "err", err)
	}
}

// hostCheck rejects requests whose Host is not allowed with 403, which
// blocks DNS rebinding. Ports are ignored and names compare case-insensitively.
func hostCheck(allowed []string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		host = strings.TrimSuffix(strings.TrimPrefix(host, "["), "]")
		if !slices.ContainsFunc(allowed, func(a string) bool { return strings.EqualFold(a, host) }) {
			http.Error(w, "forbidden host", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// cacheHeaders marks hashed build assets immutable and everything else,
// index.html included, no-cache (architecture §4.6).
func cacheHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		next.ServeHTTP(w, r)
	})
}

func securityHeaders(next http.Handler, static fs.FS) http.Handler {
	policy := scriptPolicy(static)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", policy)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}
