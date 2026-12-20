package httpapi

import (
	"compress/gzip"
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

type acceptAll struct{}

func (acceptAll) Validate(string, []byte) error { return nil }

type fetchFunc func(context.Context) (data.Sample, error)

func (f fetchFunc) Fetch(ctx context.Context) (data.Sample, error) { return f(ctx) }

func TestDetails(t *testing.T) {
	details := data.NewDetails([]data.DetailSpec{{
		Name: "bars", Timeout: time.Second, Refresh: time.Hour, CacheBytes: 1 << 20,
		Contract: "example.bars", ContractVersion: 1, Validator: acceptAll{},
		FetcherFor: func(key string) data.Fetcher {
			return fetchFunc(func(context.Context) (data.Sample, error) {
				if key == "down" {
					return data.Sample{}, &data.AcquisitionError{Code: data.CodeHTTPStatus, Message: "status 500"}
				}
				return data.Sample{Payload: fmt.Appendf(nil,
					`{"contract":"example.bars","contract_version":1,"data_version":"7","observed_at":null,"max_silence_seconds":null,"data":{"key":%q}}`, key)}, nil
			})
		},
	}}, slog.New(slog.DiscardHandler))
	h := New(data.NewService(nil, slog.New(slog.DiscardHandler)), Options{
		AllowedHosts: []string{"dash.example.test"}, Static: fstest.MapFS{}, Details: details,
	}).Handler
	get := func(path, etag string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Host = "dash.example.test"
		if etag != "" {
			req.Header.Set("If-None-Match", etag)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	ok := get("/api/v1/details/bars/aaa", "")
	if ok.Code != http.StatusOK || ok.Header().Get("ETag") != `"7"` || !strings.Contains(ok.Body.String(), `"data":{"key":"aaa"}`) {
		t.Fatalf("got %d %q %s", ok.Code, ok.Header().Get("ETag"), ok.Body)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/v1/details/bars/aaa", nil)
	req.Host = "dash.example.test"
	req.Header.Set("Accept-Encoding", "gzip, br")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	zr, err := gzip.NewReader(rec.Body)
	if err != nil {
		t.Fatal(err)
	}
	if plain, err := io.ReadAll(zr); err != nil || string(plain) != ok.Body.String() || rec.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("gzipped answer differs: %v %s", err, plain)
	}
	cases := []struct {
		path, etag string
		want       int
	}{
		{"/api/v1/details/bars/aaa", `"7"`, http.StatusNotModified},
		{"/api/v1/details/bars/down", "", http.StatusBadGateway},
		{"/api/v1/details/nope/aaa", "", http.StatusNotFound},
		{"/api/v1/details/bars/A%2Fb", "", http.StatusNotFound},
	}
	for _, c := range cases {
		if got := get(c.path, c.etag).Code; got != c.want {
			t.Errorf("%s: status %d, want %d", c.path, got, c.want)
		}
	}
}
