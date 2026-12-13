package data

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
)

func TestSubscribeThenCoalescedUpdates(t *testing.T) {
	s := NewService(slog.New(slog.DiscardHandler))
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
	s := NewService(slog.New(slog.DiscardHandler))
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
	s := NewService(slog.New(slog.DiscardHandler))
	sub, _, _ := s.Subscribe()
	sub.Cancel()
	sub.Cancel()
	if s.Clients() != 0 {
		t.Fatalf("clients %d, want 0", s.Clients())
	}
}

// TestLogsClientChanges: each change of the number of clients is logged once.
func TestLogsClientChanges(t *testing.T) {
	var out bytes.Buffer
	s := NewService(slog.New(slog.NewTextHandler(&out, nil)))
	sub, _, _ := s.Subscribe()
	sub.Cancel()
	sub.Cancel()
	got := out.String()
	if strings.Count(got, "clients changed") != 2 || !strings.Contains(got, "clients=1") || !strings.Contains(got, "clients=0") {
		t.Fatalf("log %q, want clients=1 then clients=0", got)
	}
}
