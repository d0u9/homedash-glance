package data

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

type fakeWatcher struct {
	mu      sync.Mutex
	runs    int
	running bool
	fail    error
	sink    Sink
}

func (w *fakeWatcher) Run(ctx context.Context, sink Sink) error {
	w.mu.Lock()
	w.runs++
	w.running = true
	w.sink = sink
	fail := w.fail
	w.mu.Unlock()
	defer func() { w.mu.Lock(); w.running = false; w.mu.Unlock() }()
	if fail != nil {
		return fail
	}
	<-ctx.Done()
	return nil
}

func (w *fakeWatcher) state() (int, bool, Sink) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.runs, w.running, w.sink
}

func TestWatcherFollowsClients(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &fakeWatcher{}
		svc := NewService([]SourceSpec{{ID: "m", Watcher: w, Contract: testContract, ContractVersion: 1, Validator: testValidator{}}}, slog.New(slog.DiscardHandler))
		ctx, cancel := context.WithCancel(t.Context())
		go svc.Run(ctx)
		synctest.Wait()
		if runs, _, _ := w.state(); runs != 0 {
			t.Fatal("watcher started with no client")
		}
		sub, _, _ := svc.Subscribe()
		synctest.Wait()
		_, running, sink := w.state()
		if !running {
			t.Fatal("watcher not running with a client")
		}
		if err := sink.Accept(env("2", `{"p":2}`)); err != nil {
			t.Fatal(err)
		}
		_ = sink.Accept(env("1", `{"p":1}`)) // older: dropped
		<-sub.Notify()
		if got := sub.Drain().Sources["m"].Current; string(got.Data) != `{"p":2}` {
			t.Fatalf("current %s, want version 2", got.Data)
		}
		sub.Cancel()
		synctest.Wait()
		if _, running, _ := w.state(); running {
			t.Fatal("watcher still running after client left")
		}
		cancel()
	})
}

func TestWatcherFailureRestartsWithBackoff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &fakeWatcher{fail: &AcquisitionError{Code: CodeSubscribeFailed, Message: "no verification"}}
		svc := NewService([]SourceSpec{{ID: "m", Watcher: w, Contract: testContract, ContractVersion: 1, Validator: testValidator{}}}, slog.New(slog.DiscardHandler))
		ctx, cancel := context.WithCancel(t.Context())
		go svc.Run(ctx)
		sub, _, _ := svc.Subscribe()
		<-sub.Notify()
		if e := sub.Drain().Sources["m"].LastError; e == nil || e.Code != CodeSubscribeFailed {
			t.Fatalf("error %+v", e)
		}
		time.Sleep(9 * time.Second)
		synctest.Wait()
		if runs, _, _ := w.state(); runs != 1 {
			t.Fatalf("runs %d before backoff, want 1", runs)
		}
		time.Sleep(time.Second) // failures=1: 5s × 2 = 10s
		synctest.Wait()
		if runs, _, _ := w.state(); runs != 2 {
			t.Fatalf("runs %d after backoff, want 2", runs)
		}
		cancel()
	})
}

func TestNilReturnIsFailure(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &fakeWatcher{fail: errors.New("x")}
		svc := NewService([]SourceSpec{{ID: "m", Watcher: w, Contract: testContract, ContractVersion: 1, Validator: testValidator{}}}, slog.New(slog.DiscardHandler))
		ctx, cancel := context.WithCancel(t.Context())
		go svc.Run(ctx)
		sub, _, _ := svc.Subscribe()
		<-sub.Notify()
		if e := sub.Drain().Sources["m"].LastError; e == nil || e.Code != CodeUnreachable {
			t.Fatalf("error %+v", e)
		}
		cancel()
	})
}

// retryWatcher fails every Run and asks for the next one after a delay.
type retryWatcher struct {
	runs  int
	delay time.Duration
}

func (w *retryWatcher) Run(context.Context, Sink) error {
	w.runs++
	return &RetryBy{Err: errors.New("x"), At: time.Now().Add(w.delay)}
}

// TestRetryBy: a watcher runs again at the time it names when that is before
// the end of the backoff, and never later than the backoff.
func TestRetryBy(t *testing.T) {
	for _, tc := range []struct {
		delay time.Duration
		runs  int
	}{{2 * time.Second, 2}, {time.Hour, 1}} {
		synctest.Test(t, func(t *testing.T) {
			w := &retryWatcher{delay: tc.delay}
			svc := NewService([]SourceSpec{{ID: "m", Watcher: w}}, slog.New(slog.DiscardHandler))
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			go svc.Run(ctx)
			if _, _, err := svc.Subscribe(); err != nil {
				t.Fatal(err)
			}
			time.Sleep(3 * time.Second) // the first backoff is 10s
			synctest.Wait()
			if w.runs != tc.runs {
				t.Errorf("retry after %v: %d runs in 3s, want %d", tc.delay, w.runs, tc.runs)
			}
		})
	}
}

type delayedValidator struct {
	started chan struct{}
	release chan struct{}
}

func (v delayedValidator) Validate(contract string, doc []byte) error {
	if contract == testContract && string(doc) == `{"slow":true}` {
		close(v.started)
		<-v.release
	}
	return nil
}

func TestConcurrentConfirmationsKeepLatestReceipt(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		v := delayedValidator{make(chan struct{}), make(chan struct{})}
		spec := testSource().spec
		spec.Validator = v
		svc := NewService([]SourceSpec{spec}, slog.New(slog.DiscardHandler))
		sink := sourceSink{s: svc, in: svc.sources[spec.ID].inputs[0]}
		done := make(chan error, 1)
		go func() { done <- sink.Accept(env("1", `{"slow":true}`)) }()
		<-v.started
		<-time.After(time.Second)
		if err := sink.Accept(env("1", "{}")); err != nil {
			t.Error(err)
		}
		latest := svc.Status().Sources[spec.ID].State.Current
		close(v.release)
		if err := <-done; err != nil {
			t.Fatal(err)
		}
		if got := svc.Status().Sources[spec.ID].State.Current; got != latest {
			t.Fatalf("older confirmation replaced %+v with %+v", latest, got)
		}
	})
}
