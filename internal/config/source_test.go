package config

import (
	"strings"
	"testing"
)

const base = "version: 1\nserver:\n  listen: :8080\n  allowed_hosts: [a]\nconnections:\n  producer: {base_url: 'http://producer.example.test:5678'}\n"

func TestSources(t *testing.T) {
	cases := []struct{ name, body, wantErr string }{
		{"valid all", "sources:\n  weather:\n    contract: homedash.weather\n    pull: {connection: producer, path: /weather, interval: 1m}\n", ""},
		{"no capability", "sources:\n  weather:\n    contract: homedash.weather\n", "needs a capability"},
		{"unknown connection", "sources:\n  w:\n    contract: homedash.weather\n    pull: {connection: nope, path: /w, interval: 1m}\n", `unknown connection "nope"`},
		{"short interval", "sources:\n  w:\n    contract: homedash.weather\n    pull: {connection: producer, path: /w, interval: 10ms}\n", "interval: at least"},
		{"missing contract", "sources:\n  w:\n    pull: {connection: producer, path: /w, interval: 1m}\n", "contract: required"},
		{"removed ttl", "sources:\n  w:\n    contract: homedash.weather\n    pull: {connection: producer, path: /w, interval: 1m}\n    ttl: 1h\n", "field ttl not found"},
		{"bad id", "sources:\n  Weather:\n    contract: homedash.weather\n    pull: {connection: producer, path: /w, interval: 1m}\n", "id must match"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := Load(writeFile(t, base+tc.body))
			if tc.wantErr == "" {
				if err != nil {
					t.Fatalf("unexpected error: %v", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("error %v, want it to contain %q", err, tc.wantErr)
			}
		})
	}
}

func TestDefaults(t *testing.T) {
	if got := (Pull{}).TimeoutOrDefault(); got != defaultPullTimeout {
		t.Errorf("timeout %v", got)
	}
}
