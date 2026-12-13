package httpapi

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

func TestHostCheck(t *testing.T) {
	static := fstest.MapFS{"index.html": {Data: []byte("ok")}}
	h := New(data.NewService(nil, slog.New(slog.DiscardHandler)), Options{
		AllowedHosts: []string{"dash.example.test", "127.0.0.1", "::1"},
		Heartbeat:    time.Second,
		Static:       static,
	}).Handler
	cases := []struct {
		host string
		want int
	}{
		{"dash.example.test", http.StatusOK},
		{"DASH.example.test:8080", http.StatusOK},
		{"127.0.0.1:8080", http.StatusOK},
		{"[::1]:8080", http.StatusOK},
		{"[::1]", http.StatusOK},
		{"evil.example.test", http.StatusForbidden},
		{"dash.example.test.evil.example.test", http.StatusForbidden},
		{"", http.StatusForbidden},
	}
	for _, tc := range cases {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.Host = tc.host
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != tc.want {
			t.Errorf("Host %q: status %d, want %d", tc.host, rec.Code, tc.want)
		}
		if rec.Header().Get("Content-Security-Policy") == "" && rec.Code == http.StatusOK {
			t.Errorf("Host %q: missing CSP", tc.host)
		}
	}
}

func TestAssets(t *testing.T) {
	h := New(data.NewService(nil, slog.New(slog.DiscardHandler)), Options{
		AllowedHosts: []string{"dash.example.test"},
		Heartbeat:    time.Second,
		Static:       fstest.MapFS{"assets/index.js": {Data: []byte("bundle")}},
		Assets:       fstest.MapFS{"floorplan.svg": {Data: []byte("<svg/>")}, "sub/x.svg": {Data: []byte("x")}},
	}).Handler
	for path, want := range map[string]int{
		"/files/floorplan.svg": http.StatusOK,
		"/assets/index.js":     http.StatusOK, // the frontend bundle stays reachable
		"/files/":              http.StatusNotFound,
		"/files/sub/":          http.StatusNotFound,
		"/files/none.svg":      http.StatusNotFound,
		"/files/../index.html": http.StatusNotFound,
	} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Host = "dash.example.test"
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != want && !(want == http.StatusNotFound && rec.Code >= 300 && rec.Code < 500) {
			t.Errorf("%s: status %d, want %d", path, rec.Code, want)
		}
	}
}
