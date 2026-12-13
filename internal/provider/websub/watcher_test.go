package websub

import (
	"bytes"
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

type recordingSink struct {
	mu      sync.Mutex
	samples []data.Sample
	got     chan struct{}
}

func (s *recordingSink) Accept(sample data.Sample) error {
	s.mu.Lock()
	s.samples = append(s.samples, sample)
	s.mu.Unlock()
	s.got <- struct{}{}
	return nil
}

// fakeHub verifies subscriptions against the callback and serves the topic.
type fakeHub struct {
	mu       sync.Mutex
	secret   string
	callback string
	verify   bool
	posts    int
	posted   chan struct{} // optional; receives once per subscribe request
}

func (h *fakeHub) handler(t *testing.T) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /hub", func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		h.mu.Lock()
		h.secret, h.callback, h.posts = r.Form.Get("hub.secret"), r.Form.Get("hub.callback"), h.posts+1
		verify, topic := h.verify, r.Form.Get("hub.topic")
		h.mu.Unlock()
		w.WriteHeader(http.StatusAccepted)
		if h.posted != nil {
			h.posted <- struct{}{}
		}
		if !verify {
			return
		}
		go func() {
			q := url.Values{"hub.mode": {"subscribe"}, "hub.topic": {topic}, "hub.challenge": {"c123"}, "hub.lease_seconds": {"600"}}
			resp, err := http.Get(h.callback + "?" + q.Encode())
			if err != nil {
				t.Error(err)
				return
			}
			resp.Body.Close()
		}()
	})
	mux.HandleFunc("GET /topic", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"version":"5","observed_at":"2026-12-13T07:45:00Z","data":{"p":5}}`))
	})
	return mux
}

func (h *fakeHub) push(t *testing.T, body string, secret string) int {
	t.Helper()
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	sig := base64.StdEncoding.EncodeToString(sign(secret, "msg1", ts, []byte(body)))
	req, _ := http.NewRequest(http.MethodPost, h.callback, bytes.NewReader([]byte(body)))
	req.Header.Set("webhook-id", "msg1")
	req.Header.Set("webhook-timestamp", ts)
	req.Header.Set("webhook-signature", "v1,"+sig)
	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	return resp.StatusCode
}

func setup(t *testing.T, hub *fakeHub) (*Watcher, *recordingSink) {
	hubSrv := httptest.NewServer(hub.handler(t))
	t.Cleanup(hubSrv.Close)
	var w *Watcher
	cb := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			w.ServeVerify(rw, r)
			return
		}
		w.ServePush(rw, r)
	}))
	t.Cleanup(cb.Close)
	w = New(Config{
		Client: &http.Client{}, HubURL: hubSrv.URL + "/hub", TopicURL: hubSrv.URL + "/topic",
		CallbackURL: cb.URL + "/cb", Lease: 10 * time.Minute, Resync: time.Hour,
	})
	return w, &recordingSink{got: make(chan struct{}, 10)}
}

func TestSubscribeGetAndPush(t *testing.T) {
	hub := &fakeHub{verify: true}
	w, sink := setup(t, hub)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- w.Run(ctx, sink) }()

	<-sink.got // initial GET after verification
	if s := sink.samples[0]; !strings.Contains(string(s.Payload), `"data":{"p":5}`) {
		t.Fatalf("initial sample %+v", s)
	}
	hub.mu.Lock()
	secret := hub.secret
	hub.mu.Unlock()
	if code := hub.push(t, `{"version":6,"data":{"p":6}}`, secret); code != http.StatusNoContent {
		t.Fatalf("push status %d", code)
	}
	<-sink.got
	if s := sink.samples[1]; !strings.Contains(string(s.Payload), `"version":6`) {
		t.Fatalf("pushed sample %+v", s)
	}
	if code := hub.push(t, `{"version":7,"data":{}}`, "wrong-secret"); code != http.StatusUnauthorized {
		t.Fatalf("bad signature status %d", code)
	}

	cancel()
	if err := <-done; err != nil {
		t.Fatalf("Run after cancel: %v", err)
	}
	// The lease is still valid: pushes keep arriving between runs.
	if code := hub.push(t, `{"version":8,"data":{}}`, secret); code != http.StatusNoContent {
		t.Fatalf("push between runs: %d", code)
	}
}

func TestRenewKeepsSecretAndSkipsGet(t *testing.T) {
	hub := &fakeHub{verify: true, posted: make(chan struct{}, 2)}
	w, sink := setup(t, hub)
	ctx, cancel := context.WithCancel(context.Background())
	go func() { _ = w.Run(ctx, sink) }()
	<-hub.posted
	<-sink.got
	cancel()
	hub.mu.Lock()
	first := hub.secret
	hub.mu.Unlock()

	ctx2, cancel2 := context.WithCancel(context.Background())
	defer cancel2()
	go func() { _ = w.Run(ctx2, sink) }()
	<-hub.posted
	hub.mu.Lock()
	secret := hub.secret
	hub.mu.Unlock()
	if secret != first {
		t.Fatal("renewal changed the secret")
	}
	select {
	case <-sink.got:
		t.Fatal("renewal re-read the topic")
	case <-time.After(50 * time.Millisecond):
	}
}

func TestVerifyTimeout(t *testing.T) {
	w, sink := setup(t, &fakeHub{verify: false})
	w.verifyTimeout = 20 * time.Millisecond
	err := w.Run(context.Background(), sink)
	ae, ok := err.(*data.AcquisitionError)
	if !ok || ae.Code != data.CodeSubscribeFailed {
		t.Fatalf("got %v, want subscribe_failed", err)
	}
}

func TestVerifyWithoutPendingIs404(t *testing.T) {
	w := New(Config{TopicURL: "http://n8n.example.test/topic"})
	q := url.Values{"hub.mode": {"subscribe"}, "hub.topic": {"http://n8n.example.test/topic"}, "hub.challenge": {"x"}}
	rec := httptest.NewRecorder()
	w.ServeVerify(rec, httptest.NewRequest(http.MethodGet, "/?"+q.Encode(), nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status %d", rec.Code)
	}
}

func TestSignatureTimestampWindow(t *testing.T) {
	body := []byte(`{}`)
	now := time.Now()
	h := http.Header{}
	old := strconv.FormatInt(now.Add(-6*time.Minute).Unix(), 10)
	h.Set("webhook-id", "m")
	h.Set("webhook-timestamp", old)
	h.Set("webhook-signature", "v1,"+base64.StdEncoding.EncodeToString(sign("s", "m", old, body)))
	if verifySignature(h, body, "s", now) {
		t.Fatal("accepted a timestamp outside the window")
	}
}
