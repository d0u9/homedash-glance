package data

import (
	"context"
	"errors"
	"strings"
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
	s.mu.Lock()
	defer s.mu.Unlock()
	if src.watchRun != w.runID || src.watchCancel == nil {
		return
	}
	src.watchCancel()
	src.watchCancel = nil
	src.failures++
	src.watchNext = now.Add(backoff(0, src.failures))
	st := s.states[src.spec.ID]
	st.LastError = toAcquisitionError(err, now)
	s.commitLocked(src.spec.ID, st)
	s.signalWake()
}

// sourceSink is the Sink handed to one source's watcher.
type sourceSink struct {
	s   *Service
	src *source
}

// Accept runs the accept path. A sample whose version is not newer than
// the current one is dropped silently.
func (k sourceSink) Accept(sample Sample) error {
	now := time.Now()
	cached, aerr := k.src.prepare(sample, now)
	s, id := k.s, k.src.spec.ID
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return ErrClosed
	}
	st := s.states[id]
	if aerr != nil {
		st.LastError = aerr
		s.commitLocked(id, st)
		return aerr
	}
	if cur := st.Current; cur != nil && !versionNewer(sample.Version, cur.Version) {
		return nil
	}
	k.src.failures = 0
	s.commitLocked(id, SourceState{Current: cached})
	return nil
}

// versionNewer reports whether version a wins over b. Without both
// versions the later arrival wins. Digit strings compare as numbers;
// others compare as strings (RFC 3339 times sort that way).
func versionNewer(a, b string) bool {
	if a == "" || b == "" {
		return true
	}
	if isDigits(a) && isDigits(b) {
		a, b = strings.TrimLeft(a, "0"), strings.TrimLeft(b, "0")
		if len(a) != len(b) {
			return len(a) > len(b)
		}
	}
	return a > b
}

func isDigits(s string) bool {
	return s != "" && strings.Trim(s, "0123456789") == ""
}
