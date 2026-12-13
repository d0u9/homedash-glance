package config

import "testing"

// TestPublicDurations: browsers hold no default of their own, so the public
// configuration always carries the durations they act on.
func TestPublicDurations(t *testing.T) {
	if p := (Config{}).Public(); p.Client.HiddenDisconnect != 300 {
		t.Fatalf("got %+v", p.Client)
	}
}
