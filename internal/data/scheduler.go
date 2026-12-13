package data

import (
	"context"
	"time"
)

// Retry and concurrency limits (architecture §9.4).
// ponytail: constants until server.retry and fetch_concurrency are read.
const (
	retryMin         = 5 * time.Second
	retryMax         = 5 * time.Minute
	fetchConcurrency = 4
)

type dueFetch struct {
	src   *source
	reqID uint64
}

// Run is the single scheduler loop: it starts due pulls and starts or
// stops watchers. It returns when ctx is cancelled, after every fetch and
// watcher it started has returned.
func (s *Service) Run(ctx context.Context) {
	timer := time.NewTimer(time.Hour)
	timer.Stop()
	defer s.fetches.Wait()
	for {
		p := s.plan(ctx, time.Now())
		for _, d := range p.due {
			s.fetches.Go(func() { s.refresh(ctx, d) })
		}
		for _, w := range p.watch {
			s.fetches.Go(func() { s.watch(w) })
		}
		if p.hasNext {
			timer.Reset(time.Until(p.next))
		} else {
			timer.Stop() // nothing scheduled: no idle wakeups
		}
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		case <-s.wake:
		}
	}
}

// schedule is what one planning pass decided.
type schedule struct {
	due     []dueFetch
	watch   []watchStart
	next    time.Time
	hasNext bool
}

func (p *schedule) wakeAt(t time.Time) {
	if !p.hasNext || t.Before(p.next) {
		p.next, p.hasNext = t, true
	}
}

// plan claims due pulls, starts and stops watchers and returns the next
// wake time. active is computed here, never stored.
func (s *Service) plan(ctx context.Context, now time.Time) schedule {
	s.mu.Lock()
	defer s.mu.Unlock()
	var p schedule
	if s.closed {
		return p
	}
	active := len(s.subs) > 0
	for _, src := range s.sources {
		if src.spec.Watcher != nil {
			s.planWatchLocked(ctx, src, active, now, &p)
			continue
		}
		if !active || src.requestID != 0 {
			continue
		}
		if !now.Before(src.nextRefresh) {
			s.reqSeq++
			src.requestID = s.reqSeq
			p.due = append(p.due, dueFetch{src: src, reqID: s.reqSeq})
			continue
		}
		p.wakeAt(src.nextRefresh)
	}
	return p
}

// refresh performs one fetch outside the lock and hands the result to finish.
func (s *Service) refresh(ctx context.Context, d dueFetch) {
	select {
	case s.sem <- struct{}{}:
	case <-ctx.Done():
		return
	}
	defer func() { <-s.sem }()
	fctx, cancel := context.WithTimeout(ctx, d.src.spec.Timeout)
	defer cancel()
	sample, err := d.src.spec.Fetcher.Fetch(fctx)
	if ctx.Err() != nil {
		return // shutting down
	}
	now := time.Now()
	if err != nil {
		s.finish(d, nil, toAcquisitionError(err, now), now)
		return
	}
	cached, aerr := d.src.prepare(sample, now)
	s.finish(d, cached, aerr, now)
}

// finish commits a fetch result unless a newer request superseded it.
// A failure keeps the current data.
func (s *Service) finish(d dueFetch, cached *CachedSample, aerr *AcquisitionError, now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	src := d.src
	if src.requestID != d.reqID {
		return
	}
	src.requestID = 0
	id := src.spec.ID
	st := s.states[id]
	if aerr == nil {
		st = SourceState{Current: cached}
		src.failures = 0
		src.nextRefresh = now.Add(src.spec.Interval)
	} else {
		st.LastError = aerr
		src.failures++
		src.nextRefresh = now.Add(backoff(src.spec.Interval, src.failures))
	}
	s.commitLocked(id, st)
	s.signalWake()
}

// backoff is min(retryMax, 10 × interval, retryMin × 2^failures). An
// interval of 0 (watchers) drops the interval cap.
func backoff(interval time.Duration, failures int) time.Duration {
	d := retryMax
	if v := 10 * interval; interval > 0 && v < d {
		d = v
	}
	if failures < 20 {
		if v := retryMin << failures; v < d {
			d = v
		}
	}
	return d
}

func (s *Service) signalWake() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}
