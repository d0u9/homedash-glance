package data

import (
	"context"
	"errors"
	"time"
)

// Sink is the only way an acquisition adapter writes state. Every sample
// is a full replacement and goes through the accept path.
type Sink interface {
	Accept(Sample) error
}

// Watcher keeps a subscription alive and submits samples. Run is called
// while someone is watching; its ctx is cancelled when nobody is. Run must
// return on cancellation and report failure only by returning an error;
// the core owns backoff and restarts. An adapter may keep submitting to
// the sink between runs (for example pushes that arrive before a
// subscription lease expires).
type Watcher interface {
	Run(ctx context.Context, sink Sink) error
}

// RetryBy is a failure of a Run that should be followed by another Run at At,
// even when the backoff is longer: a lease that still holds is renewed then.
type RetryBy struct {
	Err error
	At  time.Time
}

func (e *RetryBy) Error() string { return e.Err.Error() }
func (e *RetryBy) Unwrap() error { return e.Err }

type watchStart struct {
	src   *source
	ctx   context.Context
	runID uint64
}

// planWatchLocked starts a watcher when someone is watching and its restart
// time has come, and cancels it when nobody is.
func (s *Service) planWatchLocked(ctx context.Context, src *source, active bool, now time.Time, p *schedule) {
	switch {
	case !active && src.watchCancel != nil:
		src.watchCancel()
		src.watchCancel = nil
	case active && src.watchCancel == nil && !now.Before(src.watchNext):
		wctx, cancel := context.WithCancel(ctx)
		src.watchCancel = cancel
		src.watchRun++
		p.watch = append(p.watch, watchStart{src: src, ctx: wctx, runID: src.watchRun})
	case active && src.watchCancel == nil:
		p.wakeAt(src.watchNext)
	}
}

// watch runs one watcher and records its failure unless it was cancelled.
func (s *Service) watch(w watchStart) {
	src := w.src
	err := src.spec.Watcher.Run(w.ctx, sourceSink{s: s, src: src})
	if w.ctx.Err() != nil {
		return
	}
	if err == nil {
		err = errors.New("watcher returned without error")
	}
	now := time.Now()
	var change healthChange
	defer func() { change.logTo(src.log) }() // runs after the unlock below
	s.mu.Lock()
	defer s.mu.Unlock()
	if src.watchRun != w.runID || src.watchCancel == nil {
		return
	}
	src.watchCancel()
	src.watchCancel = nil
	change = s.acceptLocked(src, nil, toAcquisitionError(err, now))
	src.watchNext = now.Add(backoff(0, src.failures))
	if r, ok := errors.AsType[*RetryBy](err); ok && r.At.After(now) && r.At.Before(src.watchNext) {
		src.watchNext = r.At // a time already past would make a busy loop
	}
	s.signalWake()
}

// sourceSink is the Sink handed to one source's watcher.
type sourceSink struct {
	s   *Service
	src *source
}

// Accept runs the accept path. A sample older than the current one is
// dropped silently.
func (k sourceSink) Accept(sample Sample) error {
	now := time.Now()
	cached, aerr := k.src.prepare(sample, now)
	s := k.s
	var change healthChange
	defer func() { change.logTo(k.src.log) }() // runs after the unlock below
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return ErrClosed
	}
	change = s.acceptLocked(k.src, cached, aerr)
	if aerr != nil {
		return aerr
	}
	return nil
}
