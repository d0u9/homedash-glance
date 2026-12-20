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
		{"valid websub", "sources:\n  m:\n    contract: homedash.quote\n    websub: {connection: producer, hub: /hub, topic: /topics/m}\n", "callback_base is required"},
		{"valid file", "assets_dir: a\nsources:\n  plan:\n    contract: homedash.layout\n    file: {name: layout.json}\n", ""},
		{"file without dir", "sources:\n  plan:\n    contract: homedash.layout\n    file: {name: layout.json}\n", "needs assets_dir"},
		{"file path", "assets_dir: a\nsources:\n  plan:\n    contract: homedash.layout\n    file: {name: ../layout.json}\n", "must be a file name"},
		{"file and pull", "assets_dir: a\nsources:\n  plan:\n    contract: homedash.layout\n    file: {name: layout.json}\n    pull: {connection: producer, path: /w, interval: 1m}\n", "exclusive"},
		{"both blocks", "sources:\n  m:\n    contract: homedash.quote\n    pull: {connection: producer, path: /w, interval: 1m}\n    websub: {connection: producer, hub: /hub, topic: /t}\n", "exclusive"},
		{"short lease", "sources:\n  m:\n    contract: homedash.quote\n    websub: {connection: producer, hub: /hub, topic: /t, lease: 5s}\n", "lease: at least"},
		{"unknown connection", "sources:\n  w:\n    contract: homedash.weather\n    pull: {connection: nope, path: /w, interval: 1m}\n", `unknown connection "nope"`},
		{"short interval", "sources:\n  w:\n    contract: homedash.weather\n    pull: {connection: producer, path: /w, interval: 10ms}\n", "interval: at least"},
		{"bad up color", "client:\n  up_color: blue\n", "up_color"},
		{"bad locale", "client:\n  locale: Chinese\n", "client.locale"},
		{"missing contract", "sources:\n  w:\n    pull: {connection: producer, path: /w, interval: 1m}\n", "contract: required"},
		{"removed ttl", "sources:\n  w:\n    contract: homedash.weather\n    pull: {connection: producer, path: /w, interval: 1m}\n    ttl: 1h\n", "field ttl not found"},
		{"valid mapping", "mappings_dir: m\nsources:\n  w:\n    contract: homedash.weather\n    pull: {connection: producer, path: /w, interval: 1m}\n    mapping: other-weather.jq\n", ""},
		{"file with mapping", "assets_dir: a\nmappings_dir: m\nsources:\n  plan:\n    contract: homedash.layout\n    file: {name: layout.json}\n    mapping: plan.jq\n", "takes no mapping"},
		{"mapping without dir", "sources:\n  w:\n    contract: homedash.weather\n    pull: {connection: producer, path: /w, interval: 1m}\n    mapping: w.jq\n", "needs mappings_dir"},
		{"mapping path", "mappings_dir: m\nsources:\n  w:\n    contract: homedash.weather\n    pull: {connection: producer, path: /w, interval: 1m}\n    mapping: ../w.jq\n", "must be a file name"},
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

func TestWebSubWithCallbackBase(t *testing.T) {
	body := strings.Replace(base, "allowed_hosts: [a]\n", "allowed_hosts: [a]\n  callback_base: 'http://dash.example.test:8080'\n", 1) +
		"sources:\n  m:\n    contract: homedash.quote\n    websub: {connection: producer, hub: /hub, topic: /topics/m}\n"
	c, err := Load(writeFile(t, body))
	if err != nil {
		t.Fatal(err)
	}
	if w := c.Sources["m"].WebSub; w.LeaseOrDefault() != defaultLease || w.ResyncOrDefault() != defaultResync {
		t.Fatalf("defaults %+v", w)
	}
}
