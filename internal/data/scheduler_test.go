package data

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

type fakeFetcher struct {
	mu      sync.Mutex
	calls   int
	payload string
	err     error
}

func (f *fakeFetcher) Fetch(context.Context) (Sample, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls++
	if f.err != nil {
		return Sample{}, f.err
	}
	return env("1", f.payload), nil
}

func (f *fakeFetcher) set(payload string, err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.payload, f.err = payload, err
}

func (f *fakeFetcher) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.calls
}

func newTestService(f Fetcher) *Service {
	return NewService([]SourceSpec{{
		ID: "w", Fetcher: f, Interval: time.Minute, Timeout: time.Second,
		Contract: testContract, ContractVersion: 1, Validator: testValidator{},
	}}, slog.New(slog.DiscardHandler))
}

func TestPullOnlyWhileWatched(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &fakeFetcher{payload: `{"t":1}`}
		svc := newTestService(f)
		ctx, cancel := context.WithCancel(t.Context())
		go svc.Run(ctx)

		time.Sleep(time.Hour)
		synctest.Wait()
		if f.count() != 0 {
			t.Fatalf("fetched %d times with no client", f.count())
		}

		sub, snap, _ := svc.Subscribe()
		if _, ok := snap.Sources["w"]; !ok {
			t.Fatal("snapshot lacks configured source")
		}
		<-sub.Notify()
		batch := sub.Drain()
		if c := batch.Sources["w"].Current; c == nil || string(c.Data) != `{"t":1}` || c.ExpiresAt == nil {
			t.Fatalf("first update %+v", batch.Sources["w"])
		}

		time.Sleep(time.Minute)
		synctest.Wait()
		if f.count() != 2 {
			t.Fatalf("calls %d after one interval, want 2", f.count())
		}

		sub.Cancel()
		synctest.Wait()
		time.Sleep(time.Hour)
		synctest.Wait()
		if f.count() != 2 {
			t.Fatalf("calls %d after client left, want 2", f.count())
		}
		cancel()
	})
}

func TestFailureKeepsDataAndBacksOff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &fakeFetcher{payload: `{"t":1}`}
		svc := newTestService(f)
		ctx, cancel := context.WithCancel(t.Context())
		go svc.Run(ctx)
		sub, _, _ := svc.Subscribe()
		<-sub.Notify()
		sub.Drain()

		f.set("", &AcquisitionError{Code: CodeHTTPStatus, Message: "status 502"})
		time.Sleep(time.Minute)
		synctest.Wait()
		st := sub.Drain().Sources["w"]
		if st.Current == nil || st.LastError == nil || st.LastError.Code != CodeHTTPStatus {
			t.Fatalf("after failure %+v", st)
		}
		// failures=1: backoff = min(5m, 10m, 5s×2) = 10s
		time.Sleep(10 * time.Second)
		synctest.Wait()
		if f.count() != 3 {
			t.Fatalf("calls %d, want retry after 10s", f.count())
		}
		cancel()
	})
}

func TestInvalidPayloadIsError(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		svc := newTestService(&fakeFetcher{payload: `{bad`})
		ctx, cancel := context.WithCancel(t.Context())
		go svc.Run(ctx)
		sub, _, _ := svc.Subscribe()
		<-sub.Notify()
		st := sub.Drain().Sources["w"]
		if st.Current != nil || st.LastError == nil || st.LastError.Code != CodeInvalidJSON {
			t.Fatalf("got %+v", st)
		}
		cancel()
	})
}

func TestUncodedErrors(t *testing.T) {
	now := time.Now()
	if got := toAcquisitionError(context.DeadlineExceeded, now).Code; got != CodeTimeout {
		t.Errorf("deadline: %s", got)
	}
	if got := toAcquisitionError(errors.New("dial"), now).Code; got != CodeUnreachable {
		t.Errorf("other: %s", got)
	}
}

func TestBackoff(t *testing.T) {
	cases := []struct {
		interval time.Duration
		failures int
		want     time.Duration
	}{
		{time.Minute, 1, 10 * time.Second},
		{time.Minute, 10, 5 * time.Minute},
		{time.Second, 5, 10 * time.Second},
		{time.Hour, 100, 5 * time.Minute},
	}
	for _, tc := range cases {
		if got := backoff(tc.interval, tc.failures); got != tc.want {
			t.Errorf("backoff(%v, %d) = %v, want %v", tc.interval, tc.failures, got, tc.want)
		}
	}
}

// blockingFetcher holds every request until its context ends.
type blockingFetcher struct{ calls atomic.Int32 }

func (f *blockingFetcher) Fetch(ctx context.Context) (Sample, error) {
	f.calls.Add(1)
	<-ctx.Done()
	return Sample{}, ctx.Err()
}

// Two clients share one request in flight, and shutdown cancels it: the
// bubble fails if Run or the fetch leaves a goroutine behind.
func TestClientsShareOneFetchAndShutdownCancelsIt(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &blockingFetcher{}
		svc := newTestService(f)
		ctx, cancel := context.WithCancel(t.Context())
		done := make(chan struct{})
		go func() { svc.Run(ctx); close(done) }()
		for range 2 {
			if _, _, err := svc.Subscribe(); err != nil {
				t.Fatal(err)
			}
			synctest.Wait()
		}
		if n := f.calls.Load(); n != 1 {
			t.Fatalf("%d requests in flight, want 1", n)
		}
		start := time.Now()
		cancel()
		<-done
		if time.Since(start) != 0 {
			t.Fatal("shutdown waited for the request timeout")
		}
	})
}

func TestNoWakeupWithoutClients(t *testing.T) {
	svc := newTestService(&fakeFetcher{})
	if p := svc.plan(t.Context(), time.Now()); p.hasNext || len(p.due) != 0 {
		t.Fatalf("idle plan %+v, want nothing scheduled", p)
	}
}
