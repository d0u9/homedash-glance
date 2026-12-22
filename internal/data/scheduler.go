package data

import (
	"context"
	"time"
)

// Retry and concurrency limits (architecture §9.4).
const (
	retryMin         = 5 * time.Second
	retryMax         = 5 * time.Minute
	fetchConcurrency = 4
)

type dueFetch struct {
	in    *input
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
	active := s.activeLocked()
	for _, src := range s.sources {
		for _, in := range src.inputs {
			if in.watcher != nil {
				s.planWatchLocked(ctx, in, active, now, &p)
			} else {
				s.planPullLocked(in, active, now, &p)
			}
		}
	}
	return p
}

// planPullLocked claims a due pull when someone is watching.
func (s *Service) planPullLocked(in *input, active bool, now time.Time, p *schedule) {
	switch {
	case !active || in.requestID != 0:
	case now.Before(in.nextRefresh):
		p.wakeAt(in.nextRefresh)
	default:
		s.reqSeq++
		in.requestID = s.reqSeq
		p.due = append(p.due, dueFetch{in: in, reqID: s.reqSeq})
	}
}

// refresh performs one fetch outside the lock and hands the result to finish.
func (s *Service) refresh(ctx context.Context, d dueFetch) {
	select {
	case s.sem <- struct{}{}:
	case <-ctx.Done():
		return
	}
	defer func() { <-s.sem }()
	fctx, cancel := context.WithTimeout(ctx, d.in.src.spec.Timeout)
	defer cancel()
	sample, err := d.in.src.spec.Fetcher.Fetch(fctx)
	if ctx.Err() != nil {
		return // shutting down
	}
	now := time.Now()
	if err != nil {
		s.finish(d, nil, toAcquisitionError(err, now), now)
		return
	}
	cached, aerr := d.in.src.prepare(sample, now)
	s.finish(d, cached, aerr, now)
}

// finish commits a fetch result unless a newer request superseded it.
// A failure keeps the current data.
func (s *Service) finish(d dueFetch, cached *CachedSample, aerr *AcquisitionError, now time.Time) {
	in, spec := d.in, d.in.src.spec
	var change healthChange
	defer func() { change.logTo(in.log) }() // runs after the unlock below
	s.mu.Lock()
	defer s.mu.Unlock()
	if in.requestID != d.reqID {
		return
	}
	in.requestID = 0
	change, _ = s.acceptLocked(in, cached, aerr)
	if aerr == nil {
		in.nextRefresh = now.Add(spec.Interval)
	} else {
		in.nextRefresh = now.Add(backoff(spec.Interval, in.failures))
	}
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
