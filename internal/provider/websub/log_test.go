package websub

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

// brokenWriter is a client that went away.
type brokenWriter struct{ http.ResponseWriter }

func (brokenWriter) Write([]byte) (int, error) { return 0, errors.New("broken pipe") }

// recordChan receives each record a logger writes.
type recordChan chan string

func (c recordChan) Write(b []byte) (int, error) {
	c <- string(b)
	return len(b), nil
}

// TestLogsSubscription: a new subscription is logged at info, the renewal
// of one still leased at debug, and neither with its secret.
func TestLogsSubscription(t *testing.T) {
	w, sink := setup(t, &fakeHub{})
	records := make(recordChan, 10)
	w.cfg.Log = slog.New(slog.NewTextHandler(records, &slog.HandlerOptions{Level: slog.LevelDebug}))
	for _, want := range []string{`level=INFO msg="websub subscribed"`, `level=DEBUG msg="websub renewed"`} {
		ctx, cancel := context.WithCancel(t.Context())
		done := make(chan error, 1)
		go func() { done <- w.Run(ctx, sink) }()
		got := <-records
		cancel()
		<-done
		if !strings.Contains(got, want) || strings.Contains(got, w.secret) {
			t.Errorf("got %q, want %q and no secret", got, want)
		}
	}
}

func TestLogsUndeliveredChallenge(t *testing.T) {
	var out bytes.Buffer
	const topic = "https://producer.example.test/topic"
	w := testWatcher(t, Config{TopicURL: topic, Log: slog.New(slog.NewTextHandler(&out, nil))})
	p := w.startPending(t.Context())
	q := url.Values{"hub.mode": {"subscribe"}, "hub.topic": {topic}, "hub.challenge": {"x"},
		"hub.lease_seconds": {"600"}, "hub.request_id": {p.requestID}}
	w.ServeVerify(brokenWriter{httptest.NewRecorder()}, httptest.NewRequest(http.MethodGet, "/?"+q.Encode(), nil))
	if !strings.Contains(out.String(), "websub challenge not delivered") {
		t.Fatalf("log %q", out.String())
	}
}
