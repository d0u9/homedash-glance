package jq

import (
	"strings"
	"testing"
)

func run(t *testing.T, src, in string) (string, error) {
	t.Helper()
	m, err := Compile("test.jq", src)
	if err != nil {
		return "", err
	}
	out, err := m.Map([]byte(in))
	return string(out), err
}

func TestMap(t *testing.T) {
	out, err := run(t, `{data: {items: [.list[] | {id: .k}]}}`, `{"list":[{"k":"aaa"}]}`)
	if err != nil || out != `{"data":{"items":[{"id":"aaa"}]}}` {
		t.Fatalf("got %s, %v", out, err)
	}
}

func TestSandbox(t *testing.T) {
	t.Setenv("HOMEDASH_SECRET", "s3cret")
	cases := []struct{ name, src, wantErr string }{
		{"environment", `$ENV.HOMEDASH_SECRET // "none"`, ""},
		{"env builtin", `env.HOMEDASH_SECRET // "none"`, ""},
		{"input", `input`, "input"},
		{"no value", `empty`, "no value"},
		{"two values", `1, 2`, "more than one"},
		{"timeout", `def f: f; f`, "longer than"},
		{"runtime error", `error("bad feed")`, "bad feed"},
	}
	for _, tc := range cases {
		out, err := run(t, tc.src, `{}`)
		if tc.wantErr == "" {
			if err != nil || out != `"none"` {
				t.Errorf("%s: got %s, %v; want \"none\"", tc.name, out, err)
			}
			continue
		}
		if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
			t.Errorf("%s: err %v, want %q", tc.name, err, tc.wantErr)
		}
	}
}

func TestBigIntegersStayExact(t *testing.T) {
	out, err := run(t, `.n | tostring`, `{"n":1797148800123456789}`)
	if err != nil || out != `"1797148800123456789"` {
		t.Fatalf("got %s, %v", out, err)
	}
}

func TestCompileError(t *testing.T) {
	if _, err := Compile("broken.jq", `{`); err == nil || !strings.Contains(err.Error(), "broken.jq") {
		t.Fatalf("err %v, want the file name", err)
	}
}

func TestLateError(t *testing.T) {
	_, err := run(t, `.,error("late failure")`, "{}")
	if err == nil || !strings.Contains(err.Error(), "late failure") {
		t.Fatalf("unexpected error: %v", err)
	}
}
