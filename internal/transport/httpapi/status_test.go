package httpapi

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

func TestStatus(t *testing.T) {
	svc := data.NewService([]data.SourceSpec{{ID: "example_quotes", Contract: "homedash.quote", ContractVersion: 1}}, slog.New(slog.DiscardHandler))
	h := New(svc, Options{
		AllowedHosts: []string{"dash.example.test"},
		Heartbeat:    time.Second,
		BuildID:      "test",
		Static:       fstest.MapFS{},
	}).Handler
	req := httptest.NewRequest(http.MethodGet, "/api/v1/status", nil)
	req.Host = "dash.example.test"
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d", rec.Code)
	}
	var got map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	src := got["sources"].(map[string]any)["example_quotes"].(map[string]any)
	for _, k := range []string{"sample", "error", "contract", "contract_version", "data_version", "expired", "failures"} {
		if _, ok := src[k]; !ok {
			t.Errorf("missing %q in %v", k, src)
		}
	}
	if got["active"] != false || src["contract"] != "homedash.quote" {
		t.Errorf("unexpected body %s", rec.Body)
	}
	if svc.Clients() != 0 {
		t.Error("status subscribed a client")
	}
}

func TestStatusEncodingFailure(t *testing.T) {
	rec := httptest.NewRecorder()
	(&api{}).writeStatus(rec, statusDTO{ServerTime: time.Date(10000, 1, 1, 0, 0, 0, 0, time.UTC)})
	if rec.Code != http.StatusInternalServerError || rec.Body.Len() == 0 {
		t.Fatalf("status %d, body %q", rec.Code, rec.Body)
	}
}
