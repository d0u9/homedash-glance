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
