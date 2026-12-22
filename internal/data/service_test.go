package data

import (
	"log/slog"
	"strconv"
	"sync"
	"testing"
)

// commit is a test helper around commitLocked.
func (s *Service) commit(id string, st SourceState) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.commitLocked(id, st)
}

func TestSubscribeThenCoalescedUpdates(t *testing.T) {
	s := NewService(nil, slog.New(slog.DiscardHandler))
	s.commit("a", SourceState{})
	sub, snap, err := s.Subscribe()
	if err != nil {
		t.Fatal(err)
	}
	if snap.Revision != 1 || len(snap.Sources) != 1 {
		t.Fatalf("snapshot %+v, want revision 1 with one source", snap)
	}
	s.commit("b", SourceState{})
	s.commit("b", SourceState{})
	s.commit("a", SourceState{})
	<-sub.Notify()
	batch := sub.Drain()
	if batch.Revision != 4 || len(batch.Sources) != 2 {
		t.Fatalf("batch %+v, want revision 4 with sources a and b", batch)
	}
	if got := sub.Drain(); len(got.Sources) != 0 {
		t.Fatalf("second drain %+v, want empty", got)
	}
}

func TestCloseEndsSubscriptions(t *testing.T) {
	s := NewService(nil, slog.New(slog.DiscardHandler))
	sub, _, _ := s.Subscribe()
	if s.Clients() != 1 {
		t.Fatalf("clients %d, want 1", s.Clients())
	}
	s.Close()
	if _, ok := <-sub.Notify(); ok {
		t.Fatal("notify still open after Close")
	}
	sub.Cancel() // must not panic
	if _, _, err := s.Subscribe(); err != ErrClosed {
		t.Fatalf("Subscribe after Close: %v, want ErrClosed", err)
	}
}

func TestCancelRemovesClient(t *testing.T) {
	s := NewService(nil, slog.New(slog.DiscardHandler))
	sub, _, _ := s.Subscribe()
	sub.Cancel()
	sub.Cancel()
	if s.Clients() != 0 {
		t.Fatalf("clients %d, want 0", s.Clients())
	}
}

func TestCacheIsIsolated(t *testing.T) {
	spec := testSource().spec
	svc := NewService([]SourceSpec{spec}, slog.New(slog.DiscardHandler))
	sample := env("1", `{"v":1}`)
	if err := (sourceSink{s: svc, in: svc.sources[spec.ID].inputs[0]}).Accept(sample); err != nil {
		t.Fatal(err)
	}
	clear(sample.Payload)
	_, snap, _ := svc.Subscribe()
	if got := string(snap.Sources[spec.ID].Current.Data); got != `{"v":1}` {
		t.Fatalf("changing the input changed the cache: %q", got)
	}
	delete(snap.Sources, spec.ID)
	if _, again, _ := svc.Subscribe(); again.Sources[spec.ID].Current == nil {
		t.Fatal("changing a snapshot changed the cache")
	}
}

// Every client that subscribes while commits run sees each later revision:
// its snapshot and drained batches end at the last state.
func TestSubscribeDuringCommits(t *testing.T) {
	const commits = 500
	s := NewService(nil, slog.New(slog.DiscardHandler))
	var wg sync.WaitGroup
	wg.Go(func() {
		for i := range commits {
			s.commit("a", SourceState{Current: &CachedSample{DataVersion: strconv.Itoa(i + 1)}})
		}
	})
	for range 20 {
		wg.Go(func() {
			sub, snap, _ := s.Subscribe()
			defer sub.Cancel()
			rev := snap.Revision
			state := snap.Sources["a"]
			for rev < commits {
				<-sub.Notify()
				batch := sub.Drain()
				if len(batch.Sources) == 0 {
					continue
				}
				if batch.Revision <= rev {
					t.Errorf("revision %d after %d", batch.Revision, rev)
					return
				}
				rev, state = batch.Revision, batch.Sources["a"]
			}
			if state.Current.DataVersion != strconv.Itoa(commits) {
				t.Errorf("ended at version %s", state.Current.DataVersion)
			}
		})
	}
	wg.Wait()
}
