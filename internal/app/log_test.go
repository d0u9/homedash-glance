package app

import (
	"bytes"
	"os"
	"path/filepath"
	"regexp"
	"testing"

	"github.com/d0u9/homedash-glance/internal/config"
)

const minimal = "version: 1\nserver:\n  listen: 127.0.0.1:8080\n  allowed_hosts: [dash.example.test]\n"

// timestamps are the time field of both formats.
var timestamps = regexp.MustCompile(`(?m)^(\{"time":"[^"]*",|time=\S+ )`)

func loadConfig(t *testing.T, body string) (config.Config, error) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return config.Load(path)
}

func TestLogger(t *testing.T) {
	cases := []struct {
		name, yaml, want string
	}{
		{"default: text from info up", "", "level=INFO msg=b source=s\n"},
		{"level", "log: {level: debug}\n", "level=DEBUG msg=a source=s\nlevel=INFO msg=b source=s\n"},
		{"format", "log: {level: info, format: json}\n", `"level":"INFO","msg":"b","source":"s"}` + "\n"},
	}
	for _, tc := range cases {
		cfg, err := loadConfig(t, minimal+tc.yaml)
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		var out bytes.Buffer
		log := newLogger(cfg.Log, &out)
		log.Debug("a", "source", "s")
		log.Info("b", "source", "s")
		if got := timestamps.ReplaceAllString(out.String(), ""); got != tc.want {
			t.Errorf("%s:\ngot  %q\nwant %q", tc.name, got, tc.want)
		}
	}
	for _, bad := range []string{"log: {level: loud}\n", "log: {format: xml}\n", "log: {file: /x}\n"} {
		if _, err := loadConfig(t, minimal+bad); err == nil {
			t.Errorf("accepted %q", bad)
		}
	}
}
