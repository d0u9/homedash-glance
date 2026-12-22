package httpapi

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"github.com/d0u9/homedash-glance/internal/data"
)

// namedCallback answers with its own name.
type namedCallback string

func (c namedCallback) ServeVerify(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(c)) }
func (c namedCallback) ServePush(w http.ResponseWriter, _ *http.Request)   { _, _ = w.Write([]byte(c)) }

// TestWebSubRoutes: a source and each of its inputs have their own callback.
func TestWebSubRoutes(t *testing.T) {
	svc := data.NewService(nil, slog.New(slog.DiscardHandler))
	srv := New(svc, Options{
		AllowedHosts: []string{"dash.example.test"}, Static: fstest.MapFS{},
		WebSub: map[string]WebSubCallback{
			CallbackPath("one", ""):      namedCallback("one"),
			CallbackPath("many", "a"):    namedCallback("many a"),
			CallbackPath("many", "b-1h"): namedCallback("many b-1h"),
		},
	})
	for path, want := range map[string]string{
		"/api/v1/websub/one":       "one",
		"/api/v1/websub/many/a":    "many a",
		"/api/v1/websub/many/b-1h": "many b-1h",
		"/api/v1/websub/many":      "",
		"/api/v1/websub/many/c":    "",
		"/api/v1/websub/one/a":     "",
	} {
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			rec := httptest.NewRecorder()
			srv.Handler.ServeHTTP(rec, httptest.NewRequest(method, "http://dash.example.test"+path, nil))
			if want == "" && rec.Code != http.StatusNotFound || want != "" && rec.Body.String() != want {
				t.Errorf("%s %s: %d %q, want %q", method, path, rec.Code, rec.Body, want)
			}
		}
	}
}
