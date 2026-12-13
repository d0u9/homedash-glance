package websub

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strconv"
	"testing"
	"testing/synctest"
	"time"
)

func testWatcher(t *testing.T, cfg Config) *Watcher {
	t.Helper()
	w, err := New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	return w
}

func sample[T any](t *testing.T, path string) T {
	t.Helper()
	var value T
	raw, err := os.ReadFile("../../../contracts/websub/" + path + ".json")
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &value); err != nil {
		t.Fatal(err)
	}
	return value
}

func checkVerification(t *testing.T, form map[string]string, want int) {
	t.Helper()
	w := testWatcher(t, Config{TopicURL: form["hub.topic"]})
	p := w.startPending(t.Context())
	p.requestID = form["hub.request_id"]
	q := url.Values{}
	for k, v := range form {
		q.Set(k, v)
	}
	rec := httptest.NewRecorder()
	w.ServeVerify(rec, httptest.NewRequest(http.MethodGet, "/?"+q.Encode(), nil))
	if rec.Code != want || want == 200 && rec.Body.String() != form["hub.challenge"] {
		t.Errorf("verify: got %d want %d", rec.Code, want)
	}
}

func TestWebSubSamples(t *testing.T) {
	for path, status := range map[string]int{"valid/verify": 200, "invalid/challenge": 404, "invalid/lease": 404} {
		checkVerification(t, sample[map[string]string](t, path), status)
	}
	vectors := sample[struct {
		Signatures []struct{ Secret, Body, Timestamp string }
	}](t, "vectors")
	v := vectors.Signatures[0]
	sec, err := strconv.ParseInt(v.Timestamp, 10, 64)
	if err != nil {
		t.Fatal(err)
	}
	for path, want := range map[string]bool{"valid/push": true, "valid/mixed": true, "invalid/signature": false, "invalid/timestamp": false} {
		h := http.Header{}
		for k, val := range sample[map[string]string](t, path) {
			h.Set(k, val)
		}
		if verifySignature(h, []byte(v.Body), v.Secret, time.Unix(sec, 0)) != want {
			t.Errorf("signature sample %s", path)
		}
	}
}

func TestLeaseVectors(t *testing.T) {
	vectors := sample[struct {
		Lease struct {
			Cases []struct {
				Requested string
				Granted   int
			}
		}
	}](t, "vectors")
	if len(vectors.Lease.Cases) == 0 {
		t.Fatal("no lease vectors")
	}
	form := sample[map[string]string](t, "valid/verify")
	for _, v := range vectors.Lease.Cases {
		form["hub.lease_seconds"] = strconv.Itoa(v.Granted)
		checkVerification(t, form, 200)
		if form["hub.lease_seconds"] != v.Requested {
			form["hub.lease_seconds"] = v.Requested
			checkVerification(t, form, 404)
		}
	}
}

type headerOnly struct{}

func (headerOnly) RoundTrip(req *http.Request) (*http.Response, error) {
	reader, writer := io.Pipe()
	go func() { <-req.Context().Done(); writer.Close() }()
	return &http.Response{StatusCode: 202, Body: reader}, nil
}

func TestVerificationDeadline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := testWatcher(t, Config{Client: &http.Client{Transport: headerOnly{}}, HubURL: "https://hub.example.test"})
		start := time.Now()
		if _, err := w.subscribe(t.Context()); err == nil || time.Since(start) != w.verifyTimeout {
			t.Fatal("response body extended verification window")
		}
		p := w.startPending(t.Context())
		p.deadline = time.Now()
		if w.confirm(p.requestID, time.Minute) {
			t.Fatal("accepted expired attempt")
		}
	})
}
