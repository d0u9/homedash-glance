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
	in    *input
	ctx   context.Context
	runID uint64
}

// planWatchLocked starts a watcher when someone is watching and its restart
// time has come, and cancels it when nobody is.
func (s *Service) planWatchLocked(ctx context.Context, in *input, active bool, now time.Time, p *schedule) {
	switch {
	case !active && in.watchCancel != nil:
		in.watchCancel()
		in.watchCancel = nil
	case active && in.watchCancel == nil && (!now.Before(in.watchNext) || in.overtaken()):
		if now.Before(in.watchNext) {
			in.earlyRuns++
		}
		wctx, cancel := context.WithCancel(ctx)
		in.watchCancel = cancel
		in.watchRun++
		p.watch = append(p.watch, watchStart{in: in, ctx: wctx, runID: in.watchRun})
	case active && in.watchCancel == nil:
		p.wakeAt(in.watchNext)
	}
}

// watch runs one watcher and records its failure unless it was cancelled.
func (s *Service) watch(w watchStart) {
	in := w.in
	err := in.watcher.Run(w.ctx, sourceSink{s: s, in: in})
	if w.ctx.Err() != nil {
		return
	}
	if err == nil {
		err = errors.New("watcher returned without error")
	}
	now := time.Now()
	var change healthChange
	defer func() { change.logTo(in.log) }() // runs after the unlock below
	s.mu.Lock()
	defer s.mu.Unlock()
	if in.watchRun != w.runID || in.watchCancel == nil {
		return
	}
	in.watchCancel()
	in.watchCancel = nil
	change, _ = s.acceptLocked(in, nil, toAcquisitionError(err, now))
	in.watchNext = now.Add(backoff(0, in.failures))
	if r, ok := errors.AsType[*RetryBy](err); ok && r.At.After(now) && r.At.Before(in.watchNext) {
		in.watchNext = r.At // a time already past would make a busy loop
	}
	s.signalWake()
}

// sourceSink is the Sink handed to one input's watcher.
type sourceSink struct {
	s  *Service
	in *input
}

// Accept runs the accept path. A sample older than the current one is
// dropped silently.
func (k sourceSink) Accept(sample Sample) error {
	if comb := k.in.src.comb; comb != nil {
		return comb.accept(k, sample)
	}
	_, err := k.settle(k.in.src.prepare(sample, time.Now()))
	return err
}

// settle commits what prepare returned. accepted is false for a failed or
// dropped sample.
func (k sourceSink) settle(cached *CachedSample, aerr *AcquisitionError) (accepted bool, err error) {
	s := k.s
	var change healthChange
	defer func() { change.logTo(k.in.log) }() // runs after the unlock below
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return false, ErrClosed
	}
	change, accepted = s.acceptLocked(k.in, cached, aerr)
	if aerr != nil {
		return false, aerr
	}
	return accepted, nil
}
