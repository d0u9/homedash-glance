package data

import (
	"container/list"
	"context"
	"errors"
	"log/slog"
	"regexp"
	"sync"
	"time"
)

// DetailSpec is one configured detail resource, such as an instrument's
// daily bars. The composition root builds it from configuration.
type DetailSpec struct {
	Name string
	// FetcherFor returns the fetcher of one key; key matches DetailKey.
	FetcherFor func(key string) Fetcher
	Timeout    time.Duration
	// Refresh is how long a response is kept when it promises no
	// max_silence_seconds.
	Refresh    time.Duration
	CacheBytes int

	// Mapper, when set, turns the producer's format into the envelope.
	Mapper          Mapper
	Contract        string
	ContractVersion int
	Validator       Validator
}

// DetailKey is what a detail key may hold: an item id, never a path.
var DetailKey = regexp.MustCompile(`^[a-z0-9_-]{1,64}$`)

// ErrNoDetail is returned for a detail name nobody configured.
var ErrNoDetail = errors.New("unknown detail")

// Details answers detail requests: fetched on demand through the same
// checks as a summary sample, kept in a byte-bounded LRU per detail, never
// pushed. Concurrent requests for one key share one upstream request.
type Details struct {
	byName map[string]*detail
}

// detail is one spec and its cache. mu guards the cache and in-flight
// calls; no network I/O, parsing or validation happens while it is held.
type detail struct {
	spec     DetailSpec
	check    *source // runs prepare, the one accept-path check
	mu       sync.Mutex
	order    *list.List // of *detailEntry, most recent first
	entries  map[string]*list.Element
	bytes    int
	inflight map[string]*detailCall
}

type detailEntry struct {
	key    string
	sample *CachedSample
	until  time.Time
}

type detailCall struct {
	done   chan struct{}
	sample *CachedSample
	err    error
}

// NewDetails builds the detail caches, which log to log; it makes no request.
func NewDetails(specs []DetailSpec, log *slog.Logger) *Details {
	d := &Details{byName: make(map[string]*detail, len(specs))}
	for _, s := range specs {
		id := "details." + s.Name
		d.byName[s.Name] = &detail{
			spec: s,
			check: &source{log: log.With("source", id), spec: SourceSpec{
				ID: id, Mapper: s.Mapper, Contract: s.Contract,
				ContractVersion: s.ContractVersion, Validator: s.Validator,
			}},
			order:    list.New(),
			entries:  map[string]*list.Element{},
			inflight: map[string]*detailCall{},
		}
	}
	return d
}

// Get returns the detail for key: cached while fresh, otherwise fetched.
// A failure is an *AcquisitionError, or ErrNoDetail.
func (d *Details) Get(ctx context.Context, name, key string) (*CachedSample, error) {
	dt, ok := d.byName[name]
	if !ok || !DetailKey.MatchString(key) {
		return nil, ErrNoDetail
	}
	return dt.get(ctx, key, time.Now())
}

func (dt *detail) get(ctx context.Context, key string, now time.Time) (*CachedSample, error) {
	dt.mu.Lock()
	if el, ok := dt.entries[key]; ok {
		e := el.Value.(*detailEntry)
		if now.Before(e.until) {
			dt.order.MoveToFront(el)
			dt.mu.Unlock()
			return e.sample, nil
		}
	}
	call, shared := dt.inflight[key]
	if !shared {
		call = &detailCall{done: make(chan struct{})}
		dt.inflight[key] = call
	}
	dt.mu.Unlock()
	if !shared {
		if call.sample, call.err = dt.fetch(key, now); call.err != nil {
			dt.check.log.Warn("detail failed", "err", call.err)
		}
		dt.finish(key, call, now)
	}
	select {
	case <-call.done:
		return call.sample, call.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// fetch runs one upstream request on its own deadline, so a caller that
// goes away does not fail the others waiting on it.
func (dt *detail) fetch(key string, now time.Time) (*CachedSample, error) {
	ctx, cancel := context.WithTimeout(context.Background(), dt.spec.Timeout)
	defer cancel()
	sample, err := dt.spec.FetcherFor(key).Fetch(ctx)
	if err != nil {
		return nil, toAcquisitionError(err, now)
	}
	cached, aerr := dt.check.prepare(sample, now)
	if aerr != nil {
		return nil, aerr
	}
	return cached, nil
}

// finish stores a successful result and wakes the waiters.
func (dt *detail) finish(key string, call *detailCall, now time.Time) {
	dt.mu.Lock()
	defer dt.mu.Unlock()
	delete(dt.inflight, key)
	close(call.done)
	if call.err != nil {
		return
	}
	until := now.Add(dt.spec.Refresh)
	if exp := call.sample.ExpiresAt; exp != nil {
		until = *exp
	}
	dt.store(key, call.sample, until)
}

// store puts the entry first and drops the least recent ones over budget.
// An entry larger than the whole budget is served but not kept.
func (dt *detail) store(key string, sample *CachedSample, until time.Time) {
	if el, ok := dt.entries[key]; ok {
		dt.bytes -= len(el.Value.(*detailEntry).sample.Data)
		dt.order.Remove(el)
		delete(dt.entries, key)
	}
	size := len(sample.Data)
	if size > dt.spec.CacheBytes {
		return
	}
	dt.entries[key] = dt.order.PushFront(&detailEntry{key: key, sample: sample, until: until})
	dt.bytes += size
	for dt.bytes > dt.spec.CacheBytes {
		last := dt.order.Back()
		e := last.Value.(*detailEntry)
		dt.order.Remove(last)
		delete(dt.entries, e.key)
		dt.bytes -= len(e.sample.Data)
	}
}
