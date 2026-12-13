package httpapi

import (
	"bufio"
	"encoding/json"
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

// readEvent reads one SSE message and returns its event name and data.
func readEvent(t *testing.T, r *bufio.Reader) (string, string) {
	t.Helper()
	var event, payload string
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			t.Fatalf("read: %v", err)
		}
		line = strings.TrimSuffix(line, "\n")
		switch {
		case line == "":
			return event, payload
		case strings.HasPrefix(line, "event: "):
			event = strings.TrimPrefix(line, "event: ")
		case strings.HasPrefix(line, "data: "):
			payload = strings.TrimPrefix(line, "data: ")
		}
	}
}

func TestEventsSnapshotHeartbeatAndClose(t *testing.T) {
	svc := data.NewService(nil, slog.New(slog.DiscardHandler))
	srv := httptest.NewServer(New(svc, Options{
		AllowedHosts: []string{"127.0.0.1"},
		Heartbeat:    50 * time.Millisecond,
		BuildID:      "test-build",
		Static:       fstest.MapFS{},
	}).Handler)
	defer srv.Close()

	resp, err := http.Get(srv.URL + "/api/v1/events")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if ct := resp.Header.Get("Content-Type"); ct != "text/event-stream" {
		t.Fatalf("Content-Type %q", ct)
	}
	r := bufio.NewReader(resp.Body)

	event, payload := readEvent(t, r)
	var snap map[string]any
	if err := json.Unmarshal([]byte(payload), &snap); err != nil || event != "snapshot" {
		t.Fatalf("first event %q %s (%v), want snapshot", event, payload, err)
	}
	if snap["build_id"] != "test-build" || snap["revision"] != 0.0 || snap["sources"] == nil {
		t.Fatalf("snapshot %s", payload)
	}
	if event, _ := readEvent(t, r); event != "heartbeat" {
		t.Fatalf("second event %q, want heartbeat", event)
	}
	if svc.Clients() != 1 {
		t.Fatalf("clients %d, want 1", svc.Clients())
	}

	svc.Close()
	if _, err := io.ReadAll(r); err != nil {
		t.Fatalf("stream did not end cleanly: %v", err)
	}
}

func TestUnknownAPIPathIsJSON404(t *testing.T) {
	h := New(data.NewService(nil, slog.New(slog.DiscardHandler)), Options{AllowedHosts: []string{"example.com"}, Static: fstest.MapFS{}}).Handler
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/nope", nil))
	if rec.Code != http.StatusNotFound || rec.Header().Get("Content-Type") != "application/json" {
		t.Fatalf("status %d, Content-Type %q", rec.Code, rec.Header().Get("Content-Type"))
	}
}
