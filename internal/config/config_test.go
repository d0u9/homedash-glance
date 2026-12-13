package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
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
		{"missing hosts", "version: 1\nserver:\n  listen: :8080\n", "server.allowed_hosts: required"},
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
