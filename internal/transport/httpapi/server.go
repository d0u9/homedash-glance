// Package httpapi serves the browser-facing HTTP interface.
package httpapi

import (
	"errors"
	"github.com/d0u9/homedash-glance/internal/plugin"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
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
	BuildID      string
	PublicConfig any // sent in every snapshot; holds no secrets
	Static       fs.FS
	Assets       fs.FS                     // assets_dir, served read-only at /files/; nil when none
	WebSub       map[string]WebSubCallback // by source ID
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
	mux.HandleFunc("GET /api/v1/events", a.events)
	mux.HandleFunc("GET /api/v1/status", a.status)
	mux.HandleFunc("GET "+webSubPrefix+"{source}", a.webSub)
	mux.HandleFunc("POST "+webSubPrefix+"{source}", a.webSub)
	mux.HandleFunc("/api/", a.notFoundJSON)
	if opts.Assets != nil {
		mux.Handle("GET /files/", noListing(http.StripPrefix("/files", http.FileServerFS(opts.Assets))))
	}
	return &http.Server{
		Addr:              opts.Listen,
		Handler:           hostCheck(opts.AllowedHosts, securityHeaders(mux)),
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      writeTimeout,
		IdleTimeout:       idleTimeout,
		ErrorLog:          slog.NewLogLogger(opts.Log.Handler(), slog.LevelWarn),
	}
}

// noListing refuses directory paths, so /files/ serves files and never
// lists what the directory holds.
func noListing(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/") {
			http.NotFound(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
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

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}
