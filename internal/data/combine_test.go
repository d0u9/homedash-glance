package data

import (
	"bytes"
	"context"
	"encoding/json/v2"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/d0u9/homedash-glance/contracts"
)

// joinInputs maps {"a": {"v": n}, "b": {"v": n}} to an envelope whose version
// grows with either input. A "bad" input fails it.
var joinInputs = mapperFunc(func(doc []byte) ([]byte, error) {
	var in map[string]struct {
		V   int  `json:"v"`
		Bad bool `json:"bad"`
	}
	if err := json.Unmarshal(doc, &in); err != nil {
		return nil, err
	}
	if len(in) != 2 || in["a"].Bad || in["b"].Bad {
		return nil, errors.New("cannot map")
	}
	return env(fmt.Sprintf("%03d/%03d", in["a"].V, in["b"].V), string(doc)).Payload, nil
})

func combinedSpec(a, b Watcher) SourceSpec {
	spec := testSource().spec
	spec.Mapper, spec.Inputs = joinInputs, map[string]Watcher{"a": a, "b": b}
	return spec
}

func payload(v int) Sample { return Sample{Payload: fmt.Appendf(nil, `{"v":%d}`, v)} }

// combined is a service with one combined source and the sink of each input.
func combined() (svc *Service, a, b sourceSink) {
	svc = NewService([]SourceSpec{combinedSpec(nil, nil)}, slog.New(slog.DiscardHandler))
	in := svc.sources["s"].inputs
	return svc, sourceSink{s: svc, in: in[0]}, sourceSink{s: svc, in: in[1]}
}

func mustAccept(t *testing.T, sink Sink, s Sample) {
	t.Helper()
	if err := sink.Accept(s); err != nil {
		t.Fatal(err)
	}
}

func wantVersion(t *testing.T, svc *Service, want string) {
	t.Helper()
	if c := svc.Status().Sources["s"].State.Current; c == nil || c.DataVersion != want {
		t.Fatalf("current %+v, want version %s", c, want)
	}
}

func TestCombineWaitsForEveryInput(t *testing.T) {
	svc, a, b := combined()
	mustAccept(t, a, payload(1))
	mustAccept(t, a, payload(2))
	if st := svc.Status().Sources["s"].State; st != (SourceState{}) {
		t.Fatalf("state %+v before every input arrived, want empty", st)
	}
	mustAccept(t, b, payload(1))
	wantVersion(t, svc, "002/001")
	mustAccept(t, b, payload(2))
	wantVersion(t, svc, "002/002")
}

// TestCombineDropsWhatIsNotAccepted: an older, failing or malformed payload
// leaves nothing behind that would stop a later update of either input.
func TestCombineDropsWhatIsNotAccepted(t *testing.T) {
	svc, a, b := combined()
	mustAccept(t, a, payload(5))
	mustAccept(t, b, payload(5))
	mustAccept(t, a, payload(1)) // older: dropped without an error
	wantVersion(t, svc, "005/005")
	mustAccept(t, b, payload(6))
	wantVersion(t, svc, "005/006")
	for _, bad := range []string{`{"bad":true}`, `{`, ``, `{} {}`, `"` + strings.Repeat("x", MaxEntryBytes) + `"`} {
		if err := a.Accept(Sample{Payload: []byte(bad)}); err == nil {
			t.Fatalf("accepted %.20s", bad)
		}
	}
	mustAccept(t, b, payload(7))
	wantVersion(t, svc, "005/007")
	if e := svc.Status().Sources["s"].State.LastError; e == nil || !strings.HasPrefix(e.Message, "a: combined with the other inputs: ") {
		t.Fatalf("error %+v, want one that names a and leaves the cause open", e)
	}
	mustAccept(t, a, payload(6))
	wantVersion(t, svc, "006/007")
	if st := svc.Status().Sources["s"]; st.State.LastError != nil || st.Failures != 0 {
		t.Fatalf("after recovery %+v", st)
	}
}

// TestCombineLimitsTheTotal: the size limit covers the inputs together, also
// while one is missing.
func TestCombineLimitsTheTotal(t *testing.T) {
	svc, a, b := combined()
	big := func(n int) Sample { return Sample{Payload: []byte(`{"x":"` + strings.Repeat("x", n) + `"}`)} }
	var aerr *AcquisitionError
	if err := a.Accept(big(MaxEntryBytes - 8)); !errors.As(err, &aerr) || aerr.Code != CodeTooLarge {
		t.Fatalf("one input over the limit: %v", err)
	}
	mustAccept(t, a, big(MaxEntryBytes*2/3))
	if err := b.Accept(big(MaxEntryBytes * 2 / 3)); !errors.As(err, &aerr) || aerr.Code != CodeTooLarge {
		t.Fatalf("two inputs over the limit: %v", err)
	}
	if svc.Status().Sources["s"].State.Current != nil {
		t.Fatal("an oversized document was accepted")
	}
}

func TestCombineConcurrentInputs(t *testing.T) {
	svc, a, b := combined()
	src := svc.sources["s"]
	src.spec.Mapper = mapperFunc(func(doc []byte) ([]byte, error) {
		// The order of the inputs is fixed for as long as a document is made;
		// the summary lock is free meanwhile.
		if src.comb.mu.TryLock() {
			src.comb.mu.Unlock()
			return nil, errors.New("mapped without the source's lock")
		}
		svc.mu.Lock()
		defer svc.mu.Unlock()
		return joinInputs(doc)
	})
	var wg sync.WaitGroup
	for _, sink := range []sourceSink{a, b} {
		wg.Go(func() {
			for v := range 100 {
				if err := sink.Accept(payload(v)); err != nil {
					t.Error(err)
				}
			}
		})
	}
	wg.Wait()
	wantVersion(t, svc, "099/099")
}

// TestCombineShowsEveryFailure: browsers get the first failing input by name,
// with that input's count; the status has them all, and so does the log.
func TestCombineShowsEveryFailure(t *testing.T) {
	log, lines := logLines()
	svc := NewService([]SourceSpec{combinedSpec(nil, nil)}, log)
	in := svc.sources["s"].inputs
	bad := Sample{Payload: []byte(`{`)}
	_ = sourceSink{s: svc, in: in[0]}.Accept(bad)
	for range 3 {
		_ = sourceSink{s: svc, in: in[1]}.Accept(bad)
	}
	st := svc.Status().Sources["s"]
	if st.Failures != 1 || st.State.LastError == nil || st.State.LastError.Message != "a: payload is not valid JSON" {
		t.Errorf("source shows %+v with %d failures, want a's", st.State.LastError, st.Failures)
	}
	if a, b := st.Inputs["a"], st.Inputs["b"]; a.Failures != 1 || b.Failures != 3 || b.LastError == nil || len(st.Inputs) != 2 {
		t.Errorf("inputs %+v", st.Inputs)
	}
	want := `level=WARN msg="source failing" source=s input=a err="invalid_json: payload is not valid JSON"
level=WARN msg="source failing" source=s input=b err="invalid_json: payload is not valid JSON"`
	if got := strings.Join(lines(), "\n"); got != want {
		t.Errorf("log %s, want %s", got, want)
	}
	if one := NewService([]SourceSpec{testSource().spec}, log).Status().Sources["s"]; one.Inputs != nil {
		t.Errorf("a source with one input lists %+v", one.Inputs)
	}
}

// TestCombineKeepsBodies: a joined body reads as it does alone, and the
// document follows contracts/topics.
func TestCombineKeepsBodies(t *testing.T) {
	reg, err := contracts.NewRegistry(contracts.Files)
	if err != nil {
		t.Fatal(err)
	}
	svc, a, b := combined()
	var doc []byte
	svc.sources["s"].spec.Mapper = mapperFunc(func(d []byte) ([]byte, error) {
		doc = bytes.Clone(d)
		return env("1", "{}").Payload, nil
	})
	const body = `{"n":12345678901234567890.10,"s":"<&>","n2":1,"n2":2}`
	mustAccept(t, a, Sample{Payload: []byte(body)})
	mustAccept(t, b, Sample{Payload: []byte("\"\xff\"")}) // a source with one topic takes this too
	if want := `{"a":` + body + `,"b":"` + "\xff" + `"}`; strings.TrimSpace(string(doc)) != want {
		t.Errorf("document %q, want %q", doc, want)
	}
	mustAccept(t, b, payload(1))
	mustAccept(t, a, payload(1))
	if err := reg.Validate("homedash.topics", doc); err != nil {
		t.Errorf("document %s: %v", doc, err)
	}
}

// TestJoinedVersionVectors runs contracts/topics/vectors.json#/data_version.
func TestJoinedVersionVectors(t *testing.T) {
	raw, err := contracts.Files.ReadFile("topics/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Versions []struct {
			Case, Held, Received string
			Wins                 bool
		} `json:"data_version"`
	}
	if err := json.Unmarshal(raw, &v, json.MatchCaseInsensitiveNames(true)); err != nil || len(v.Versions) == 0 {
		t.Fatalf("%d vectors, %v", len(v.Versions), err)
	}
	for _, c := range v.Versions {
		if got := compareVersions(c.Received, c.Held) > 0; got != c.Wins {
			t.Errorf("%s: wins %v, want %v", c.Case, got, c.Wins)
		}
	}
}

// TestCombineInputsFailApart: each input restarts on its own backoff, and one
// that recovers does not clear the error of another.
func TestCombineInputsFailApart(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		failure := &AcquisitionError{Code: CodeSubscribeFailed, Message: "no verification"}
		a, b := &fakeWatcher{}, &fakeWatcher{fail: failure}
		svc := NewService([]SourceSpec{combinedSpec(a, b)}, slog.New(slog.DiscardHandler))
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		go svc.Run(ctx)
		sub, _, _ := svc.Subscribe()
		synctest.Wait()
		_, _, sinkA := a.state()
		_, _, sinkB := b.state()
		mustAccept(t, sinkB, payload(1)) // a push outside a run clears b's error
		mustAccept(t, sinkA, payload(1))
		wantVersion(t, svc, "001/001")
		time.Sleep(10 * time.Second)
		synctest.Wait()
		if runs, _, _ := b.state(); runs != 2 {
			t.Fatalf("b ran %d times, want 2", runs)
		}
		if runs, running, _ := a.state(); runs != 1 || !running {
			t.Fatalf("a ran %d times, running %v; b's failure must not touch it", runs, running)
		}
		mustAccept(t, sinkA, payload(2))
		wantVersion(t, svc, "002/001")
		e := svc.Status().Sources["s"].State.LastError
		if e == nil || e.Code != CodeSubscribeFailed || e.Message != "b: no verification" {
			t.Fatalf("error %+v, want b's", e)
		}
		mustAccept(t, sinkB, payload(2))
		if e := svc.Status().Sources["s"].State.LastError; e != nil {
			t.Fatalf("error %+v after b recovered", e)
		}
		b.mu.Lock()
		b.fail = nil
		b.mu.Unlock()
		sub.Cancel()
		synctest.Wait()
		if _, running, _ := a.state(); running {
			t.Fatal("a still runs with no client")
		}
	})
}

// failingWatcher submits its body, if any, and fails.
type failingWatcher struct {
	body string
	err  error
	runs atomic.Int32
}

func (w *failingWatcher) Run(_ context.Context, sink Sink) error {
	w.runs.Add(1)
	if w.body != "" {
		return sink.Accept(Sample{Payload: []byte(w.body)})
	}
	return w.err
}

// runFor runs a service with one client for d and returns its warnings.
func runFor(t *testing.T, spec SourceSpec, d time.Duration) (svc *Service, warnings func() int) {
	log, lines := logLines()
	svc = NewService([]SourceSpec{spec}, log)
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	go svc.Run(ctx)
	if _, _, err := svc.Subscribe(); err != nil {
		t.Fatal(err)
	}
	<-time.After(d)
	synctest.Wait()
	return svc, func() int {
		n := 0
		for _, l := range lines() {
			if strings.HasPrefix(l, "level=WARN") {
				n++
			}
		}
		return n
	}
}

// TestRejectionLoggedOnce: a body that stays bad is logged once with its
// details, and again only when they change.
func TestRejectionLoggedOnce(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &failingWatcher{body: `{"bad":true}`}
		var detail atomic.Value
		detail.Store("first detail")
		spec := testSource().spec
		spec.Watcher = w
		spec.Mapper = mapperFunc(func([]byte) ([]byte, error) { return nil, errors.New(detail.Load().(string)) })
		_, warnings := runFor(t, spec, time.Hour)
		if n := warnings(); n != 1 || w.runs.Load() < 5 {
			t.Errorf("%d warnings in %d runs, want 1", n, w.runs.Load())
		}
		detail.Store("second detail")
		time.Sleep(time.Hour)
		synctest.Wait()
		if n := warnings(); n != 1 {
			t.Errorf("%d warnings after the details changed, want 1", n)
		}
	})
}

// TestRetryTimes: a run asks for an earlier retry than the backoff, and one
// that failed on a combined document is run again as soon as another input is
// accepted, but one that failed for a reason of its own is not.
func TestRetryTimes(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		early := &failingWatcher{err: &RetryBy{Err: errors.New("x"), At: time.Now().Add(2 * time.Second)}}
		spec := testSource().spec
		spec.Watcher = early
		if runFor(t, spec, 2*time.Second); early.runs.Load() != 2 {
			t.Errorf("%d runs by the time asked for, want 2", early.runs.Load())
		}
	})
	for _, tc := range []struct {
		name string
		a    *failingWatcher
		want int32
	}{
		{"combined", &failingWatcher{body: `{"bad":true}`}, 2},
		{"its own", &failingWatcher{err: errors.New("hub down")}, 1},
	} {
		synctest.Test(t, func(t *testing.T) {
			b := &fakeWatcher{}
			spec := combinedSpec(tc.a, b)
			svc := NewService([]SourceSpec{spec}, slog.New(slog.DiscardHandler))
			a := sourceSink{s: svc, in: svc.sources["s"].inputs[0]}
			mustAccept(t, a, payload(1))
			mustAccept(t, sourceSink{s: svc, in: svc.sources["s"].inputs[1]}, payload(1))
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			go svc.Run(ctx)
			_, _, _ = svc.Subscribe()
			time.Sleep(time.Second)
			_, _, sinkB := b.state()
			mustAccept(t, sinkB, payload(2))
			synctest.Wait()
			if got := tc.a.runs.Load(); got != tc.want {
				t.Errorf("%s: %d runs after the other input, want %d", tc.name, got, tc.want)
			}
		})
	}
}

// TestBusyNeighbour: an input that stays bad gets few early retries, however
// often another one is accepted.
func TestBusyNeighbour(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a, b := &failingWatcher{body: `{"bad":true}`}, &fakeWatcher{}
		svc := NewService([]SourceSpec{combinedSpec(a, b)}, slog.New(slog.DiscardHandler))
		for _, in := range svc.sources["s"].inputs {
			mustAccept(t, sourceSink{s: svc, in: in}, payload(1))
		}
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		go svc.Run(ctx)
		_, _, _ = svc.Subscribe()
		for v := range 600 {
			time.Sleep(time.Second)
			_, _, sinkB := b.state()
			mustAccept(t, sinkB, payload(2+v))
		}
		synctest.Wait()
		if n := a.runs.Load(); n > 8 {
			t.Errorf("%d runs in 10 minutes", n)
		}
	})
}

func TestOlderClearsError(t *testing.T) {
	svc, a, b := combined()
	mustAccept(t, a, payload(5))
	mustAccept(t, b, payload(5))
	_ = a.Accept(Sample{Payload: []byte(`{"bad":true}`)})
	mustAccept(t, a, payload(4))
	wantVersion(t, svc, "005/005")
	if st := svc.Status().Sources["s"]; st.State.LastError != nil || st.Failures != 0 {
		t.Fatalf("after an older body %+v", st)
	}
}

// TestEarlyRunAfterOutage: failures of another kind do not use up the early
// runs, so an input refused after a long outage still gets one.
func TestEarlyRunAfterOutage(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a, b := &fakeWatcher{fail: errors.New("hub down")}, &fakeWatcher{}
		svc := NewService([]SourceSpec{combinedSpec(a, b)}, slog.New(slog.DiscardHandler))
		for _, in := range svc.sources["s"].inputs {
			mustAccept(t, sourceSink{s: svc, in: in}, payload(1))
		}
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		go svc.Run(ctx)
		_, _, _ = svc.Subscribe()
		time.Sleep(time.Hour)
		synctest.Wait()
		before, _, sinkA := a.state()
		_, _, sinkB := b.state()
		_ = sinkA.Accept(Sample{Payload: []byte(`{"bad":true}`)})
		mustAccept(t, sinkB, payload(2))
		synctest.Wait()
		if after, _, _ := a.state(); after != before+1 {
			t.Errorf("%d runs after the other input, want 1", after-before)
		}
	})
}
