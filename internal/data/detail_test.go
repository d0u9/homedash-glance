package data

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

// keyFetcher answers every key with data naming it; gate, when set, holds
// each request until it is closed.
type keyFetcher struct {
	calls atomic.Int32
	gate  chan struct{}
	data  func(key string) string
}

func (f *keyFetcher) fetcherFor(key string) Fetcher {
	return fetchFunc(func(ctx context.Context) (Sample, error) {
		f.calls.Add(1)
		if f.gate != nil {
			<-f.gate
		}
		return env("1", f.data(key)), nil
	})
}

type fetchFunc func(ctx context.Context) (Sample, error)

func (f fetchFunc) Fetch(ctx context.Context) (Sample, error) { return f(ctx) }

func testDetail(f *keyFetcher, cacheBytes int) *detail {
	d := NewDetails([]DetailSpec{{
		Name: "bars", FetcherFor: f.fetcherFor, Timeout: time.Second, Refresh: time.Hour,
		CacheBytes: cacheBytes, Contract: testContract, ContractVersion: 1, Validator: testValidator{},
	}}, slog.New(slog.DiscardHandler))
	return d.byName["bars"]
}

func TestDetailCache(t *testing.T) {
	f := &keyFetcher{data: func(key string) string { return `{"k":"` + key + `"}` }}
	dt := testDetail(f, 2*len(`{"k":"aa"}`))
	at := time.Date(2026, 1, 1, 0, 30, 0, 0, time.UTC) // the envelope expires at 01:00
	get := func(key string, now time.Time) string {
		t.Helper()
		s, err := dt.get(context.Background(), key, now)
		if err != nil {
			t.Fatal(err)
		}
		return string(s.Data)
	}
	get("aa", at)
	get("aa", at)
	if n := f.calls.Load(); n != 1 {
		t.Fatalf("a fresh entry was fetched again: %d calls", n)
	}
	get("aa", at.Add(time.Hour))
	if n := f.calls.Load(); n != 2 {
		t.Fatalf("an entry past max_silence_seconds was served: %d calls", n)
	}
	get("bb", at)
	get("cc", at) // over budget: aa, the least recent, goes
	get("bb", at)
	get("aa", at)
	if n := f.calls.Load(); n != 5 {
		t.Fatalf("calls = %d, want 5: bb kept, aa evicted", n)
	}
}

type mapFunc func([]byte) ([]byte, error)

func (f mapFunc) Map(b []byte) ([]byte, error) { return f(b) }

func TestDetailMapping(t *testing.T) {
	f := &keyFetcher{data: func(key string) string { return `{"foreign":"` + key + `"}` }}
	d := NewDetails([]DetailSpec{{
		Name: "bars", FetcherFor: f.fetcherFor, Timeout: time.Second, Refresh: time.Hour,
		CacheBytes: 1 << 20, Contract: testContract, ContractVersion: 1, Validator: testValidator{},
		Mapper: mapFunc(func(b []byte) ([]byte, error) { return bytes.Replace(b, []byte("foreign"), []byte("k"), 1), nil }),
	}}, slog.New(slog.DiscardHandler))
	s, err := d.Get(context.Background(), "bars", "aa")
	if err != nil || string(s.Data) != `{"k":"aa"}` {
		t.Fatalf("data = %v, err = %v, want the mapped data", s, err)
	}
}

func TestDetailRejects(t *testing.T) {
	f := &keyFetcher{data: func(string) string { return `{"x":"bad"}` }}
	dt := testDetail(f, 1<<20)
	for range 2 {
		_, err := dt.get(context.Background(), "aa", time.Date(2026, 1, 1, 0, 30, 0, 0, time.UTC))
		var ae *AcquisitionError
		if !errors.As(err, &ae) || ae.Code != CodeRejected {
			t.Fatalf("err = %v, want a rejection", err)
		}
	}
	if n := f.calls.Load(); n != 2 {
		t.Fatalf("a rejected response was cached: %d calls", n)
	}
	d := &Details{byName: map[string]*detail{"bars": dt}}
	for _, c := range []struct{ name, key string }{{"nope", "aa"}, {"bars", "../x"}, {"bars", ""}} {
		if _, err := d.Get(context.Background(), c.name, c.key); !errors.Is(err, ErrNoDetail) {
			t.Errorf("Get(%q, %q) = %v, want ErrNoDetail", c.name, c.key, err)
		}
	}
}

func TestDetailCoalesces(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &keyFetcher{gate: make(chan struct{}), data: func(string) string { return `{}` }}
		dt := testDetail(f, 1<<20)
		var wg sync.WaitGroup
		for range 3 {
			wg.Go(func() {
				if _, err := dt.get(context.Background(), "aa", time.Date(2026, 1, 1, 0, 30, 0, 0, time.UTC)); err != nil {
					t.Error(err)
				}
			})
		}
		synctest.Wait() // one request holds the gate, the others wait on it
		close(f.gate)
		wg.Wait()
		if n := f.calls.Load(); n != 1 {
			t.Fatalf("concurrent requests made %d upstream calls, want 1", n)
		}
	})
}
