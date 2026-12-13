package jsonptr

import (
	"encoding/json"
	"testing"
)

func TestGet(t *testing.T) {
	var doc any
	_ = json.Unmarshal([]byte(`{"a":{"b":[10,{"c":null}]},"x/y":1,"m~n":2,"":3}`), &doc)
	cases := []struct {
		ptr  string
		want string // JSON of the value; empty means not found
	}{
		{"", `{"":3,"a":{"b":[10,{"c":null}]},"m~n":2,"x/y":1}`},
		{"/a/b/0", `10`},
		{"/a/b/1/c", `null`},
		{"/x~1y", `1`},
		{"/m~0n", `2`},
		{"/", `3`},
		{"/a/b/2", ``},
		{"/a/b/01", ``},
		{"/a/b/-1", ``},
		{"/a/missing", ``},
		{"/a/b/0/deeper", ``},
	}
	for _, tc := range cases {
		p, err := Parse(tc.ptr)
		if err != nil {
			t.Fatalf("Parse(%q): %v", tc.ptr, err)
		}
		v, ok := p.Get(doc)
		got := ""
		if ok {
			b, _ := json.Marshal(v)
			got = string(b)
		}
		if got != tc.want {
			t.Errorf("%q: got %s, want %s", tc.ptr, got, tc.want)
		}
	}
}

func TestParseErrors(t *testing.T) {
	for _, s := range []string{"a", "/a~", "/a~2"} {
		if _, err := Parse(s); err == nil {
			t.Errorf("Parse(%q): want error", s)
		}
	}
}
