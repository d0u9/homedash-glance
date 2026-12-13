package websub

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

// loopHub is a hub and topic reached without a network, so a test can run in
// a synctest bubble. It verifies each subscription and counts topic reads.
type loopHub struct {
	w *Watcher

	mu     sync.Mutex
	down   bool
	reads  int
	secret string
}

func (h *loopHub) RoundTrip(r *http.Request) (*http.Response, error) {
	rec := httptest.NewRecorder()
	h.mu.Lock()
	defer h.mu.Unlock()
	switch {
	case h.down:
		rec.WriteHeader(http.StatusInternalServerError)
	case r.Method == http.MethodGet:
		h.reads++
		_, _ = rec.WriteString(`{}`)
	default:
		_ = r.ParseForm()
		h.secret = r.Form.Get("hub.secret")
		rec.WriteHeader(http.StatusAccepted)
		q := url.Values{"hub.request_id": {r.Form.Get("hub.request_id")}, "hub.mode": {"subscribe"},
			"hub.topic": {r.Form.Get("hub.topic")}, "hub.challenge": {"c"}, "hub.lease_seconds": {"600"}}
		time.AfterFunc(time.Millisecond, func() { // after the response
			h.w.ServeVerify(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/?"+q.Encode(), nil))
		})
	}
	return rec.Result(), nil
}

func (h *loopHub) set(down bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.down = down
}

func (h *loopHub) wantReads(t *testing.T, when string, want int) {
	t.Helper()
	synctest.Wait()
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.reads != want {
		t.Errorf("%s: %d topic reads, want %d", when, h.reads, want)
	}
}

// switchSink rejects while told to.
type switchSink struct {
	mu     sync.Mutex
	reject error
}

func (s *switchSink) set(err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.reject = err
}

func (s *switchSink) Accept(data.Sample) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.reject
}

func loopSetup(t *testing.T) (*loopHub, *switchSink) {
	h := &loopHub{}
	h.w = testWatcher(t, Config{
		Client: &http.Client{Transport: h}, HubURL: "http://producer.example.test/hub", TopicURL: "http://producer.example.test/topic",
		CallbackURL: "http://dash.example.test/cb", Lease: 10 * time.Minute, Resync: time.Hour,
	})
	return h, &switchSink{}
}

// start runs the watcher until stop, which returns what Run returned, and
// gives it a second of the bubble's time to subscribe.
func (h *loopHub) start(t *testing.T, sink data.Sink) (stop func() error, done chan error) {
	ctx, cancel := context.WithCancel(t.Context())
	done = make(chan error, 1)
	go func() { done <- h.w.Run(ctx, sink) }()
	<-time.After(time.Second)
	return func() error { cancel(); return <-done }, done
}

// TestRereadAfterFailure: a failed renewal and a rejected push both end the
// Run, and the next one reads the topic although the lease still holds.
func TestRereadAfterFailure(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h, sink := loopSetup(t)
		_, done := h.start(t, sink)
		h.wantReads(t, "new subscription", 1)
		h.set(true)
		if err := <-done; err == nil {
			t.Fatal("a failed renewal did not end the run")
		}
		h.set(false)
		_, done = h.start(t, sink)
		h.wantReads(t, "after a failed renewal", 2)

		refused := errors.New("refused")
		sink.set(refused)
		h.pushRefused(t)
		if err := <-done; !errors.Is(err, refused) {
			t.Fatalf("run ended with %v, want the rejection", err)
		}
		sink.set(nil)
		stop, _ := h.start(t, sink)
		h.wantReads(t, "after a rejected push", 3)
		if err := stop(); err != nil {
			t.Fatal(err)
		}

		// Between runs nothing is read, but the next one makes up for it.
		sink.set(refused)
		h.pushRefused(t)
		h.wantReads(t, "rejected between runs", 3)
		sink.set(nil)
		stop, _ = h.start(t, sink)
		h.wantReads(t, "next run", 4)
		if err := stop(); err != nil { // the old signal must not end this run
			t.Fatal(err)
		}
	})
}

func (h *loopHub) pushRefused(t *testing.T) {
	t.Helper()
	h.mu.Lock()
	secret := h.secret
	h.mu.Unlock()
	rec := httptest.NewRecorder()
	h.w.ServePush(rec, signedPush(secret, `{}`))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("rejected push answered %d", rec.Code)
	}
}

// TestResyncRunsOnBetweenRuns: clients that come and go within the lease do
// not put the resync off.
func TestResyncRunsOnBetweenRuns(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h, sink := loopSetup(t)
		for range 14 { // 70 minutes in all
			stop, _ := h.start(t, sink)
			time.Sleep(4 * time.Minute)
			if err := stop(); err != nil {
				t.Fatal(err)
			}
			time.Sleep(time.Minute - time.Second)
		}
		h.wantReads(t, "70 minutes of short visits", 2)
	})
}

// sinkFunc adapts a function to data.Sink.
type sinkFunc func() error

func (f sinkFunc) Accept(data.Sample) error { return f() }

// TestAcceptedAfterRejection: a push refused during a read does not fail the
// run once a later body is accepted; the topic is only read once more.
func TestAcceptedAfterRejection(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h, _ := loopSetup(t)
		calls := 0
		var sink sinkFunc
		sink = func() error {
			calls++
			switch calls {
			case 1: // the first read; its result is not committed yet
				h.pushRefused(t)
			case 2:
				return errors.New("refused")
			}
			return nil
		}
		stop, _ := h.start(t, sink)
		h.wantReads(t, "after the rejection", 2)
		if err := stop(); err != nil || calls != 3 {
			t.Fatalf("run ended with %v after %d bodies, want none and 3", err, calls)
		}
	})
}

// TestRejectionKeepsTheLease: a run that fails while its lease holds asks to
// be run again when the lease is to be renewed.
func TestRejectionKeepsTheLease(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h, sink := loopSetup(t)
		sink.set(errors.New("refused"))
		begin := time.Now()
		_, done := h.start(t, sink)
		var retry *data.RetryBy
		if err := <-done; !errors.As(err, &retry) || retry.At.Sub(begin).Round(time.Second) != 8*time.Minute {
			t.Fatalf("run ended with %v, retry %+v; want one at 80%% of 10 minutes", err, retry)
		}
		// Nine minutes in, the renewal is overdue and a minute is left.
		time.Sleep(begin.Add(9*time.Minute + time.Millisecond).Sub(time.Now()))
		if !errors.As(h.w.retryBy(errors.New("refused"), begin.Add(8*time.Minute)), &retry) || time.Until(retry.At).Round(time.Second) != 30*time.Second {
			t.Fatalf("late retry in %v, want half a minute", time.Until(retry.At))
		}
	})
}

// TestPushMakesUpForRejection: the same when an accepted push follows before
// the run has noticed the refused one.
func TestPushMakesUpForRejection(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h, sink := loopSetup(t)
		stop, _ := h.start(t, sink)
		if err := stop(); err != nil {
			t.Fatal(err)
		}
		sink.set(errors.New("refused"))
		h.pushRefused(t)
		sink.set(nil)
		rec := httptest.NewRecorder()
		h.w.ServePush(rec, signedPush(h.secret, `{}`))
		if renew, err := h.w.wait(t.Context(), time.Now().Add(time.Minute)); renew || err != nil || !h.w.takeDueGet() {
			t.Fatalf("status %d, renew %v, error %v; want a read and no failure", rec.Code, renew, err)
		}
	})
}
