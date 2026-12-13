package config

import (
	"encoding/json"
	"strings"
	"testing"
)

const withSource = base + "sources:\n  m:\n    contract: homedash.quote\n    pull: {connection: producer, path: /m, interval: 1m}\n"

func TestDashboard(t *testing.T) {
	cases := []struct{ name, body, wantErr string }{
		{"valid", "dashboard:\n  widgets:\n    - type: metric\n      width: 3\n      bindings:\n        value: {source: m, path: /qqq}\n", ""},
		{"unknown source", "dashboard:\n  widgets:\n    - type: metric\n      bindings:\n        value: {source: nope}\n", `unknown source "nope"`},
		{"bad path", "dashboard:\n  widgets:\n    - type: metric\n      bindings:\n        value: {source: m, path: qqq}\n", "bindings.value.path"},
		{"too wide", "dashboard:\n  columns: 4\n  widgets:\n    - type: metric\n      width: 5\n", "width: must be between 1 and 4"},
		{"missing type", "dashboard:\n  widgets:\n    - title: x\n", "type: required"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := Load(writeFile(t, withSource+tc.body))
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

func TestPublicConfig(t *testing.T) {
	c, err := Load(writeFile(t, withSource+"client:\n  hidden_disconnect: 2m\n  locale: zh-CN\ndashboard:\n  title: Home\n  widgets:\n    - type: metric\n      options: {precision: 2}\n      bindings:\n        value: {source: m, path: /qqq}\n"))
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(c.Public())
	want := `{"client":{"hidden_disconnect":120,"locale":"zh-CN"},"sources":{"m":{"contract":"homedash.quote"}},"dashboard":{"title":"Home","columns":12,"widgets":[{"type":"metric","options":{"precision":2},"bindings":{"value":{"source":"m","path":"/qqq"}}}]}}`
	if string(b) != want {
		t.Fatalf("got  %s\nwant %s", b, want)
	}
	if strings.Contains(string(b), "producer") {
		t.Fatal("public config leaks a connection")
	}
}

// TestPublicDurations: browsers hold no default of their own, so the public
// configuration always carries the durations they act on.
func TestPublicDurations(t *testing.T) {
	if p := (Config{}).Public(); p.Client.HiddenDisconnect != 300 {
		t.Fatalf("got %+v", p.Client)
	}
}
