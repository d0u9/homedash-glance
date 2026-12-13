package websub

import (
	"bytes"
	"context"
	"crypto/hmac"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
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
	posts    int
	posted   chan struct{} // optional; receives once per subscribe request
}

func (h *fakeHub) handler(t *testing.T) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /hub", func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		h.mu.Lock()
		h.secret, h.callback, h.posts = r.Form.Get("hub.secret"), r.Form.Get("hub.callback"), h.posts+1
		topic, callback := r.Form.Get("hub.topic"), h.callback
		h.mu.Unlock()
		w.WriteHeader(http.StatusAccepted)
		if h.posted != nil {
			h.posted <- struct{}{}
		}
		go func() {
			q := url.Values{"hub.request_id": {r.Form.Get("hub.request_id")}, "hub.mode": {"subscribe"}, "hub.topic": {topic}, "hub.challenge": {"c123"}, "hub.lease_seconds": {"600"}}
			resp, err := http.Get(callback + "?" + q.Encode())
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

// signedPush is a push of body signed with secret now.
func signedPush(secret, body string) *http.Request {
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	req.Header.Set("webhook-id", "msg1")
	req.Header.Set("webhook-timestamp", ts)
	req.Header.Set("webhook-signature", "v1,"+base64.StdEncoding.EncodeToString(sign(secret, "msg1", ts, []byte(body))))
	return req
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
	w = testWatcher(t, Config{
		Client: &http.Client{}, HubURL: hubSrv.URL + "/hub", TopicURL: hubSrv.URL + "/topic",
		CallbackURL: cb.URL + "/cb", Lease: 10 * time.Minute, Resync: time.Hour,
	})
	return w, &recordingSink{got: make(chan struct{}, 10)}
}

func TestSubscribeGetAndPush(t *testing.T) {
	hub := &fakeHub{}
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
	hub := &fakeHub{posted: make(chan struct{}, 2)}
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
	if !hmac.Equal([]byte(secret), []byte(first)) {
		t.Fatal("renewal changed the secret")
	}
	select {
	case <-sink.got:
		t.Fatal("renewal re-read the topic")
	case <-time.After(50 * time.Millisecond):
	}
}

func TestReturnAfterExpirySubscribesAnew(t *testing.T) {
	hub := &fakeHub{}
	w, sink := setup(t, hub)
	run := func() string {
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan error, 1)
		go func() { done <- w.Run(ctx, sink) }()
		<-sink.got // the initial GET
		cancel()
		if err := <-done; err != nil {
			t.Fatal(err)
		}
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return hub.secret
	}
	first := run()
	w.mu.Lock()
	w.leaseUntil = time.Now()
	w.mu.Unlock()
	second := run()
	if hmac.Equal([]byte(first), []byte(second)) {
		t.Fatal("a new subscription reused the expired secret")
	}
	if code := hub.push(t, `{"version":9,"data":{}}`, first); code != http.StatusUnauthorized {
		t.Fatalf("push signed with the expired secret: status %d", code)
	}
}

func TestResyncRecoversMissedPush(t *testing.T) {
	w, sink := setup(t, &fakeHub{})
	w.cfg.Resync = 20 * time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- w.Run(ctx, sink) }()
	<-sink.got // the initial GET
	<-sink.got // no push arrived, the topic is read again
	cancel()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

func TestVerifyWithoutPendingIs404(t *testing.T) {
	w := testWatcher(t, Config{TopicURL: "http://producer.example.test/topic"})
	q := url.Values{"hub.mode": {"subscribe"}, "hub.topic": {"http://producer.example.test/topic"}, "hub.challenge": {"x"},
		"hub.lease_seconds": {"600"}, "hub.request_id": {strings.Repeat("a", 64)}}
	rec := httptest.NewRecorder()
	w.ServeVerify(rec, httptest.NewRequest(http.MethodGet, "/?"+q.Encode(), nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status %d", rec.Code)
	}
}

// TestSignatureVectors exercises homedash.websub v1 with independent digests.
func TestSignatureVectors(t *testing.T) {
	vectors := sample[struct {
		Signatures []struct {
			Secret, ID, Timestamp, Body string
			Signature                   string `json:"webhook-signature"`
		}
		Window []struct {
			Offset int64 `json:"now_minus_timestamp_seconds"`
			Accept bool
		}
	}](t, "vectors")
	if len(vectors.Signatures) == 0 || len(vectors.Window) == 0 {
		t.Fatal("missing signature or clock vectors")
	}
	for _, v := range vectors.Signatures {
		body := []byte(v.Body)
		got := "v1," + base64.StdEncoding.EncodeToString(sign(v.Secret, v.ID, v.Timestamp, body))
		if !hmac.Equal([]byte(got), []byte(v.Signature)) {
			t.Errorf("%s: got %q, want %q", v.ID, got, v.Signature)
		}
		sec, err := strconv.ParseInt(v.Timestamp, 10, 64)
		if err != nil {
			t.Fatal(err)
		}
		h := http.Header{}
		h.Set("webhook-id", v.ID)
		h.Set("webhook-timestamp", v.Timestamp)
		h.Set("webhook-signature", v.Signature)
		for _, w := range vectors.Window {
			if verifySignature(h, body, v.Secret, time.Unix(sec+w.Offset, 0)) != w.Accept {
				t.Errorf("%s: offset %+ds, want accept=%t", v.ID, w.Offset, w.Accept)
			}
		}
		h.Set("webhook-signature", "v1,invalid "+v.Signature)
		if !verifySignature(h, body, v.Secret, time.Unix(sec, 0)) {
			t.Errorf("%s: rejected matching second signature", v.ID)
		}
	}
}

// pushSink answers like the accept path: a rejected sample is an error;
// an accepted or stale one is not.
type pushSink struct{ reject bool }

func (s pushSink) Accept(data.Sample) error {
	if s.reject {
		return errors.New("rejected")
	}
	return nil
}

// TestPushResponseVectors runs contracts/websub/vectors.json#/push_responses
// against ServePush.
func TestPushResponseVectors(t *testing.T) {
	vectors := sample[struct {
		PushResponses struct {
			Cases []struct {
				Case, Signature, Body, Sample string
				Subscribed, Expired           bool
				Skew                          int64 `json:"skew_seconds"`
				Status                        int
			}
		} `json:"push_responses"`
	}](t, "vectors")
	const secret = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	for _, c := range vectors.PushResponses.Cases {
		w := testWatcher(t, Config{})
		if c.Subscribed {
			if !c.Expired {
				w.leaseUntil = time.Now().Add(time.Minute)
			}
			w.secret, w.sink = secret, pushSink{reject: c.Sample == "rejected"}
		}
		body := []byte(`{}`)
		if c.Body == "over_limit" {
			body = bytes.Repeat([]byte(" "), data.MaxEntryBytes+1)
		}
		ts := strconv.FormatInt(time.Now().Unix()-c.Skew, 10)
		req := httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(body))
		req.Header.Set("webhook-id", "example-push")
		req.Header.Set("webhook-timestamp", ts)
		switch c.Signature {
		case "valid":
			req.Header.Set("webhook-signature", "v1,"+base64.StdEncoding.EncodeToString(sign(secret, "example-push", ts, body)))
		case "wrong_secret":
			req.Header.Set("webhook-signature", "v1,"+base64.StdEncoding.EncodeToString(sign("other", "example-push", ts, body)))
		}
		rec := httptest.NewRecorder()
		w.ServePush(rec, req)
		if rec.Code != c.Status {
			t.Errorf("%s: status %d, want %d", c.Case, rec.Code, c.Status)
		}
	}
	if len(vectors.PushResponses.Cases) == 0 {
		t.Fatal("no push response vectors")
	}
}

func TestVerificationAttempt(t *testing.T) {
	w := testWatcher(t, Config{TopicURL: "https://producer.example.test/topic"})
	old := w.startPending(t.Context())
	current := w.startPending(t.Context())
	q := url.Values{"hub.mode": {"subscribe"}, "hub.topic": {w.cfg.TopicURL}, "hub.challenge": {"example"}}
	verify := func(id, lease string, want int) {
		q.Set("hub.request_id", id)
		q.Set("hub.lease_seconds", lease)
		rec := httptest.NewRecorder()
		w.ServeVerify(rec, httptest.NewRequest(http.MethodGet, "/?"+q.Encode(), nil))
		if rec.Code != want {
			t.Errorf("got %d want %d", rec.Code, want)
		}
	}
	verify(old.requestID, "600", 404)
	verify(current.requestID, "", 404)
	verify(current.requestID, "60", 200)
	verify(current.requestID, "60", 404)
	if !hmac.Equal([]byte(w.secret), []byte(current.secret)) || w.leaseUntil.Sub(<-current.verified) != 12*time.Second {
		t.Fatal("wrong lease")
	}
}

type stalledTransport struct{}

func (stalledTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if _, ok := req.Context().Deadline(); !ok {
		return &http.Response{StatusCode: 200, Body: http.NoBody}, nil
	}
	<-req.Context().Done()
	return nil, req.Context().Err()
}

func TestRequestDeadline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := testWatcher(t, Config{Client: &http.Client{Transport: stalledTransport{}}, HubURL: "https://producer.example.test/hub", TopicURL: "https://producer.example.test/topic"})
		start := time.Now()
		if w.postHub(t.Context(), nil, &pending{}) == nil || w.get(t.Context(), &recordingSink{}) == nil || time.Since(start) != 2*requestTimeout {
			t.Fatal("missing HTTP deadline")
		}
	})
}
