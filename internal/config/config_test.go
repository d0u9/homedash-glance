package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func writeFile(t *testing.T, body string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestLoad(t *testing.T) {
	cases := []struct {
		name, body, wantErr string
	}{
		{"valid", "version: 1\nserver:\n  listen: 127.0.0.1:8080\n  allowed_hosts: [dash.example.test]\n", ""},
		{"unknown key", "version: 1\nserver:\n  listen: 127.0.0.1:8080\n  allowed_hosts: [a]\n  lisen: x\n", "lisen"},
		{"wrong version", "version: 2\nserver:\n  listen: 127.0.0.1:8080\n  allowed_hosts: [a]\n", "version: must be 1"},
		{"missing listen", "version: 1\nserver:\n  allowed_hosts: [a]\n", "server.listen: required"},
		{"listen without port", "version: 1\nserver:\n  listen: 127.0.0.1\n  allowed_hosts: [a]\n", "server.listen:"},
		{"overflowing port", "version: 1\nserver:\n  listen: dash.example.test:65536\n  allowed_hosts: [a]\n", "server.listen:"},
		{"negative port", "version: 1\nserver:\n  listen: dash.example.test:-1\n  allowed_hosts: [a]\n", "server.listen:"},
		{"missing hosts", "version: 1\nserver:\n  listen: :8080\n", "server.allowed_hosts: required"},
		{"bad heartbeat", "version: 1\nserver:\n  listen: :8080\n  allowed_hosts: [a]\n  heartbeat: soon\n", "heartbeat"},
		{"negative heartbeat", "version: 1\nserver:\n  listen: :8080\n  allowed_hosts: [a]\n  heartbeat: -1s\n", "server.heartbeat: must be positive"},
		{"empty host", "version: 1\nserver:\n  listen: :8080\n  allowed_hosts: ['']\n", "allowed_hosts[0]: empty"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := Load(writeFile(t, tc.body))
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

func TestValidateReportsAll(t *testing.T) {
	err := Config{}.Validate()
	for _, want := range []string{"version", "server.listen", "server.allowed_hosts"} {
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("error %v, want it to mention %q", err, want)
		}
	}
}

func TestHeartbeatInterval(t *testing.T) {
	c, err := Load(writeFile(t, "version: 1\nserver:\n  listen: :8080\n  allowed_hosts: [a]\n  heartbeat: 3s\n"))
	if err != nil {
		t.Fatal(err)
	}
	if got := c.Server.HeartbeatInterval(); got != 3*time.Second {
		t.Fatalf("heartbeat %v, want 3s", got)
	}
	if got := (Server{}).HeartbeatInterval(); got != defaultHeartbeat {
		t.Fatalf("default heartbeat %v, want %v", got, defaultHeartbeat)
	}
}

func TestValidateKinds(t *testing.T) {
	c := Config{Sources: map[string]Source{"b": {Contract: "x.unknown"}, "a": {Contract: "homedash.sensor"}}}
	err := c.ValidateKinds(func(kind string) bool { return kind == "homedash.sensor" })
	if err == nil || err.Error() != "sources.b.contract: x.unknown is not a kind this build or its plugins implement" {
		t.Fatal(err)
	}
}

func TestLimits(t *testing.T) {
	server := Server{Listen: ":8080", AllowedHosts: []string{"a"}}
	if server.ClientLimit() != 50 || server.MemoryLimitBytes() != 300<<20 {
		t.Fatalf("defaults %d clients, %d bytes", server.ClientLimit(), server.MemoryLimitBytes())
	}
	server.MaxClients, server.MemoryLimitMiB = 2, 64
	if server.ClientLimit() != 2 || server.MemoryLimitBytes() != 64<<20 {
		t.Fatalf("configured %d clients, %d bytes", server.ClientLimit(), server.MemoryLimitBytes())
	}
	details := func(mib int) map[string]Detail { return map[string]Detail{"a": {CacheMiB: mib}, "b": {}} }
	if errs := (Config{Server: server, Details: details(31)}).validateLimits(); len(errs) != 0 {
		t.Fatalf("caches of 63 MiB refused: %v", errs)
	}
	if errs := (Config{Server: server, Details: details(32)}).validateLimits(); len(errs) != 1 {
		t.Fatalf("caches of 64 MiB: %v, want one error", errs)
	}
	if errs := (Config{Server: Server{MaxClients: -1, MemoryLimitMiB: -1}}).validateLimits(); len(errs) != 2 {
		t.Fatalf("negative limits: %v, want two errors", errs)
	}
}
