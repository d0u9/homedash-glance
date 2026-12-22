package data

import (
	"errors"
	"log/slog"
	"maps"
	"sync"
)

// ErrClosed is returned by Subscribe after Close.
var ErrClosed = errors.New("data: service closed")

// Service owns summary state. One mutex guards it; no network I/O, JSON
// parsing or blocking send happens while it is held.
type Service struct {
	mu      sync.Mutex
	rev     uint64
	reqSeq  uint64
	sources map[string]*source
	states  map[string]SourceState
	subs    map[*Subscription]struct{}
	closed  bool
	log     *slog.Logger

	wake    chan struct{} // capacity 1; wakes the scheduler
	sem     chan struct{} // bounds concurrent fetches
	fetches sync.WaitGroup
}

// NewService returns a service for the given sources, which log to log. Every source starts
// with an empty state, so the first snapshot lists them all.
func NewService(specs []SourceSpec, log *slog.Logger) *Service {
	s := &Service{
		sources: make(map[string]*source, len(specs)),
		states:  make(map[string]SourceState, len(specs)),
		subs:    map[*Subscription]struct{}{},
		log:     log,
		wake:    make(chan struct{}, 1),
		sem:     make(chan struct{}, fetchConcurrency),
	}
	for _, spec := range specs {
		s.sources[spec.ID] = &source{spec: spec, log: log.With("source", spec.ID)}
		s.states[spec.ID] = SourceState{}
	}
	return s
}

// Subscription receives coalesced change notifications for one client.
type Subscription struct {
	svc    *Service
	notify chan struct{} // capacity 1; closed on Cancel or Close
	dirty  map[string]struct{}
}

// Subscribe atomically captures the current snapshot and registers a
// subscriber, so every later change has a revision above the snapshot's.
func (s *Service) Subscribe() (*Subscription, Snapshot, error) {
	clients := 0
	defer func() { s.logClients(clients, clients > 0) }() // runs after the unlock below
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil, Snapshot{}, ErrClosed
	}
	sub := &Subscription{svc: s, notify: make(chan struct{}, 1), dirty: map[string]struct{}{}}
	s.subs[sub] = struct{}{}
	clients = len(s.subs)
	s.signalWake()
	return sub, Snapshot{Revision: s.rev, Sources: maps.Clone(s.states)}, nil
}

func (s *Service) logClients(n int, changed bool) {
	if changed {
		s.log.Info("clients changed", "clients", n)
	}
}

// Clients is the number of connected subscribers.
func (s *Service) Clients() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.subs)
}

// Close rejects new subscribers and ends every subscription.
func (s *Service) Close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return
	}
	s.closed = true
	for sub := range s.subs {
		delete(s.subs, sub)
		close(sub.notify)
	}
}

// commitLocked stores a source's new state and marks it dirty for every
// subscriber. The caller holds s.mu.
func (s *Service) commitLocked(id string, st SourceState) {
	s.rev++
	s.states[id] = st
	for sub := range s.subs {
		sub.dirty[id] = struct{}{}
		select {
		case sub.notify <- struct{}{}:
		default:
		}
	}
}

// Notify signals that Drain may return changes. It is closed when the
// subscription ends.
func (sub *Subscription) Notify() <-chan struct{} { return sub.notify }

// Drain returns the latest state of every source changed since the last
// Drain, at the current revision. Sources is empty when nothing changed.
func (sub *Subscription) Drain() Snapshot {
	s := sub.svc
	s.mu.Lock()
	defer s.mu.Unlock()
	batch := Snapshot{Revision: s.rev, Sources: make(map[string]SourceState, len(sub.dirty))}
	for id := range sub.dirty {
		batch.Sources[id] = s.states[id]
	}
	clear(sub.dirty)
	return batch
}

// Cancel ends the subscription. Safe to call after Close.
func (sub *Subscription) Cancel() {
	s := sub.svc
	clients, changed := 0, false
	defer func() { s.logClients(clients, changed) }() // runs after the unlock below
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.subs[sub]; ok {
		delete(s.subs, sub)
		clients, changed = len(s.subs), true
		close(sub.notify)
		s.signalWake()
	}
}
