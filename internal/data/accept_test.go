package data

import (
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"testing"
	"time"
)

const testContract = "example.test"

// testValidator accepts every document except data holding "bad".
type testValidator struct{}

func (testValidator) Validate(contract string, doc []byte) error {
	if contract != EnvelopeContract && strings.Contains(string(doc), "bad") {
		return errors.New("/x: invented violation")
	}
	return nil
}

// env wraps data in an envelope of testContract version 1 that expires
// one hour after 2026-01-01.
func env(version, data string) Sample {
	return envelopeOf(testContract, 1, version, data)
}

func envelopeOf(contract string, cv int, version, data string) Sample {
	return Sample{Payload: fmt.Appendf(nil,
		`{"contract":%q,"contract_version":%d,"data_version":%q,"observed_at":"2026-01-01T00:00:00Z","max_silence_seconds":3600,"data":%s}`,
		contract, cv, version, data)}
}

func testSource() *source {
	return &source{log: slog.New(slog.DiscardHandler), spec: SourceSpec{ID: "s", Contract: testContract, ContractVersion: 1, Validator: testValidator{}}}
}

func TestPrepare(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 30, 0, 0, time.UTC)
	cached, aerr := testSource().prepare(env("7", `{"a":1}`), now)
	if aerr != nil {
		t.Fatal(aerr)
	}
	want := time.Date(2026, 1, 1, 1, 0, 0, 0, time.UTC)
	if string(cached.Data) != `{"a":1}` || cached.DataVersion != "7" || !cached.ExpiresAt.Equal(want) {
		t.Fatalf("got %+v", cached)
	}
	cases := []struct {
		name   string
		sample Sample
		code   string
	}{
		{"other kind", envelopeOf("example.other", 1, "1", `{}`), CodeContractMismatch},
		{"other version", envelopeOf(testContract, 2, "1", `{}`), CodeContractMismatch},
		{"bad data", env("1", `{"bad":1}`), CodeRejected},
		{"not json", Sample{Payload: []byte(`{`)}, CodeInvalidJSON},
	}
	for _, tc := range cases {
		if _, aerr := testSource().prepare(tc.sample, now); aerr == nil || aerr.Code != tc.code {
			t.Errorf("%s: got %v, want %s", tc.name, aerr, tc.code)
		}
	}
}

func TestMismatchNamesBothVersions(t *testing.T) {
	_, aerr := testSource().prepare(envelopeOf(testContract, 2, "1", `{}`), time.Now())
	for _, want := range []string{"example.test version 2", "example.test version 1", "mapping"} {
		if !strings.Contains(aerr.Message, want) {
			t.Errorf("message %q lacks %q", aerr.Message, want)
		}
	}
}

func TestNoPromiseNeverExpires(t *testing.T) {
	raw := `{"contract":"example.test","contract_version":1,"data_version":"1","observed_at":null,"max_silence_seconds":null,"data":{}}`
	cached, aerr := testSource().prepare(Sample{Payload: []byte(raw)}, time.Now())
	if aerr != nil || cached.ExpiresAt != nil || cached.ObservedAt != nil {
		t.Fatalf("got %+v, %v", cached, aerr)
	}
}

func TestEqualVersionConfirms(t *testing.T) {
	src := testSource()
	svc := NewService([]SourceSpec{src.spec}, slog.New(slog.DiscardHandler))
	src = svc.sources["s"]
	now := time.Now()
	accept := func(s Sample) {
		cached, aerr := src.prepare(s, now)
		svc.mu.Lock()
		svc.acceptLocked(src, cached, aerr)
		svc.mu.Unlock()
	}
	accept(env("5", `{"v":5}`))
	accept(Sample{Payload: []byte(`{`)})
	accept(env("5", `{"v":"other"}`))
	st := svc.states["s"]
	if st.LastError != nil || src.failures != 0 || string(st.Current.Data) != `{"v":5}` {
		t.Fatalf("after confirm %+v, failures %d", st, src.failures)
	}
	rev := svc.rev
	accept(env("4", `{"v":4}`))
	accept(env("5", `{"v":5}`))
	if svc.rev != rev {
		t.Fatal("an older or confirming sample with no error committed a revision")
	}
}

func TestCompareVersions(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"10", "9", 1},
		{"9", "10", -1},
		{"010", "10", 0},
		{"5", "5", 0},
		{"2026-12-13T08:00:00Z", "2026-12-13T07:00:00Z", 1},
	}
	for _, tc := range cases {
		if got := compareVersions(tc.a, tc.b); got != tc.want {
			t.Errorf("compareVersions(%q, %q) = %d, want %d", tc.a, tc.b, got, tc.want)
		}
	}
}

// TestDecodeErrorDoesNotQuoteData: what cannot be decoded reaches neither the
// browser nor the log.
func TestDecodeErrorDoesNotQuoteData(t *testing.T) {
	raw := `{"contract":"example.test","contract_version":1,"data_version":"1","observed_at":"private","max_silence_seconds":null,"data":{}}`
	_, aerr := testSource().prepare(Sample{Payload: []byte(raw)}, time.Now())
	if aerr == nil || strings.Contains(aerr.Message+aerr.LogValue().String(), "private") {
		t.Fatalf("got %v", aerr)
	}
}

func TestEnvelopeIgnoresCaseVariants(t *testing.T) {
	s := env("1", "{}")
	s.Payload = append(s.Payload[:len(s.Payload)-1], `,"DATA_VERSION":"999","DATA":{"other":true}}`...)
	got, err := testSource().prepare(s, time.Now())
	if err != nil || got.DataVersion != "1" || string(got.Data) != "{}" {
		t.Fatalf("sample %+v, error %v", got, err)
	}
}

func TestConfirmationRefreshesTiming(t *testing.T) {
	svc := NewService([]SourceSpec{testSource().spec}, slog.New(slog.DiscardHandler))
	src := svc.sources["s"]
	now := time.Now()
	accept := func(sample Sample, at time.Time) *CachedSample {
		cached, err := src.prepare(sample, at)
		if err != nil {
			t.Fatal(err)
		}
		svc.mu.Lock()
		defer svc.mu.Unlock()
		svc.acceptLocked(src, cached, nil)
		return svc.states["s"].Current
	}
	s := env("1", "{}")
	s.Payload = []byte(strings.Replace(string(s.Payload), `"2026-01-01T00:00:00Z"`, "null", 1))
	first := accept(s, now)
	later := now.Add(time.Minute)
	got := accept(s, later)
	if !got.ReceivedAt.Equal(later) || !got.ExpiresAt.Equal(later.Add(time.Hour)) || !first.ReceivedAt.Equal(now) {
		t.Fatalf("first %+v, confirmed %+v", first, got)
	}
	got = accept(env("1", `{"other":true}`), later.Add(time.Minute))
	if string(got.Data) != "{}" || got.ObservedAt == nil || !got.ExpiresAt.Equal(got.ObservedAt.Add(time.Hour)) {
		t.Fatalf("observed confirmation %+v", got)
	}
}

func TestRejectUnrepresentableExpiry(t *testing.T) {
	for _, tc := range []struct{ observed, seconds string }{
		{"9999-12-31T23:59:59Z", "1"},
		{"2026-01-01T00:00:00Z", "9223372037"},
	} {
		s := env("1", "{}")
		s.Payload = []byte(strings.NewReplacer("2026-01-01T00:00:00Z", tc.observed, "3600", tc.seconds).Replace(string(s.Payload)))
		if got, err := testSource().prepare(s, time.Now()); got != nil || err == nil || err.Code != CodeRejected {
			t.Errorf("%v: got %+v, err %v", tc, got, err)
		}
	}
}
