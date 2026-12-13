package data

import (
	"log/slog"
	"testing"
	"time"
)

func TestStatusDoesNotActivate(t *testing.T) {
	svc := NewService([]SourceSpec{{ID: "example_weather", Contract: "homedash.weather", ContractVersion: 1}}, slog.New(slog.DiscardHandler))
	st := svc.Status()
	if st.Active || st.Clients != 0 {
		t.Fatalf("status with no subscriber: active=%v clients=%d", st.Active, st.Clients)
	}
	src := st.Sources["example_weather"]
	if src.Contract != "homedash.weather" || src.ContractVersion != 1 {
		t.Fatalf("source status: %+v", src)
	}
	if svc.Status().Active {
		t.Fatal("reading status made the service active")
	}
}

func TestExpired(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	at := func(d time.Duration) *time.Time { v := now.Add(d); return &v }
	cases := []struct {
		name    string
		current *CachedSample
		want    bool
	}{
		{"no sample", nil, false},
		{"no promise", &CachedSample{}, false},
		{"before expiry", &CachedSample{ExpiresAt: at(time.Second)}, false},
		{"at expiry", &CachedSample{ExpiresAt: at(0)}, true},
		{"after expiry", &CachedSample{ExpiresAt: at(-time.Second)}, true},
	}
	for _, tc := range cases {
		st := SourceStatus{State: SourceState{Current: tc.current}}
		if got := st.Expired(now); got != tc.want {
			t.Errorf("%s: Expired = %v, want %v", tc.name, got, tc.want)
		}
	}
}
