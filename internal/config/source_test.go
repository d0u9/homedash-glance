package config

import (
	"strings"
	"testing"
	"time"
)

const base = "version: 1\nserver:\n  listen: :8080\n  allowed_hosts: [a]\nconnections:\n  n8n: {base_url: 'http://n8n.example.test:5678'}\n"

func TestSources(t *testing.T) {
	cases := []struct{ name, body, wantErr string }{
		{"valid all", "sources:\n  weather:\n    pull: {connection: n8n, path: /webhook/weather, interval: 1m}\n    fields: all\n", ""},
		{"valid map", "sources:\n  weather:\n    pull: {connection: n8n, path: /w, interval: 1m}\n    fields: {temp: /main/temp}\n", ""},
		{"no capability", "sources:\n  weather:\n    fields: all\n", "needs a capability"},
		{"valid websub", "sources:\n  m:\n    websub: {connection: n8n, hub: /hub, topic: /topics/m}\n    ttl: 1h\n    fields: all\n", "callback_base is required"},
		{"both blocks", "sources:\n  m:\n    pull: {connection: n8n, path: /w, interval: 1m}\n    websub: {connection: n8n, hub: /hub, topic: /t}\n    fields: all\n", "exclusive"},
		{"websub without ttl", "sources:\n  m:\n    websub: {connection: n8n, hub: /hub, topic: /t}\n    fields: all\n", "ttl: required for websub"},
		{"short lease", "sources:\n  m:\n    websub: {connection: n8n, hub: /hub, topic: /t, lease: 5s}\n    fields: all\n", "lease: at least"},
		{"unknown connection", "sources:\n  w:\n    pull: {connection: nope, path: /w, interval: 1m}\n    fields: all\n", `unknown connection "nope"`},
		{"short interval", "sources:\n  w:\n    pull: {connection: n8n, path: /w, interval: 10ms}\n    fields: all\n", "interval: at least"},
		{"zero ttl", "sources:\n  w:\n    pull: {connection: n8n, path: /w, interval: 1m}\n    ttl: 0s\n    fields: all\n", "ttl: must be positive"},
		{"missing fields", "sources:\n  w:\n    pull: {connection: n8n, path: /w, interval: 1m}\n", "fields: required"},
		{"bad fields scalar", "sources:\n  w:\n    pull: {connection: n8n, path: /w, interval: 1m}\n    fields: some\n", "want `all`"},
		{"bad pointer", "sources:\n  w:\n    pull: {connection: n8n, path: /w, interval: 1m}\n    fields: {t: main}\n", "fields.t"},
		{"bad id", "sources:\n  Weather:\n    pull: {connection: n8n, path: /w, interval: 1m}\n    fields: all\n", "id must match"},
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
	ttl := time.Hour
	s := Source{Pull: &Pull{Interval: time.Minute}}
	if got := s.EffectiveTTL(); got != 3*time.Minute {
		t.Errorf("pull TTL %v, want 3m", got)
	}
	s.TTL = &ttl
	if got := s.EffectiveTTL(); got != time.Hour {
		t.Errorf("written TTL %v, want 1h", got)
	}
	if got := (Pull{}).TimeoutOrDefault(); got != defaultPullTimeout {
		t.Errorf("timeout %v", got)
	}
}

func TestWebSubWithCallbackBase(t *testing.T) {
	body := strings.Replace(base, "allowed_hosts: [a]\n", "allowed_hosts: [a]\n  callback_base: 'http://dash.example.test:8080'\n", 1) +
		"sources:\n  m:\n    websub: {connection: n8n, hub: /hub, topic: /topics/m}\n    ttl: 1h\n    fields: all\n"
	c, err := Load(writeFile(t, body))
	if err != nil {
		t.Fatal(err)
	}
	if w := c.Sources["m"].WebSub; w.LeaseOrDefault() != defaultLease || w.ResyncOrDefault() != defaultResync {
		t.Fatalf("defaults %+v", w)
	}
}
