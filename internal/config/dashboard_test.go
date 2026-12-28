package config

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/d0u9/homedash-glance/contracts"
)

const page = "dashboard:\n  pages:\n  - widgets:\n"

const withSource = base + "sources:\n  m:\n    contract: homedash.quote\n    pull: {connection: producer, path: /m, interval: 1m}\n"

func TestDashboard(t *testing.T) {
	cases := []struct{ name, body, wantErr string }{
		{"valid", page + "    - type: metric\n      size: small\n      bindings:\n        value: {source: m, path: /qqq}\n", ""},
		{"unknown source", page + "    - type: metric\n      size: small\n      bindings:\n        value: {source: nope}\n", `unknown source "nope"`},
		{"bad path", page + "    - type: metric\n      size: small\n      bindings:\n        value: {source: m, path: qqq}\n", "bindings.value.path"},
		{"page full", page + "    - {type: metric, size: xlarge}\n    - {type: metric, size: xlarge}\n    - {type: metric, size: xlarge}\n    - {type: metric, size: xlarge}\n    - {type: metric, size: small}\n", "dashboard.pages[0]: widgets take 33 cells, a page holds 32"},
		{"missing size", page + "    - type: metric\n", "size"},
		{"missing type", page + "    - {title: x, size: small}\n", "type"},
		{"route", "dashboard:\n  routes:\n    tv:\n      pages:\n      - widgets:\n        - {type: metric, size: small, bindings: {value: {source: m, path: /qqq}}}\n", ""},
		{"reserved route", "dashboard:\n  routes:\n    api: {pages: []}\n", "dashboard.routes.api: want"},
		{"route page full", "dashboard:\n  routes:\n    tv:\n      pages:\n      - widgets:\n        - {type: m, size: xlarge}\n        - {type: m, size: xlarge}\n        - {type: m, size: xlarge}\n        - {type: m, size: xlarge}\n        - {type: m, size: small}\n", "dashboard.routes.tv.pages[0]: widgets take 33"},
		{"markets site", "markets: {url: 'https://markets.example.test/'}\n", ""},
		{"markets site is no web address", "markets: {url: 'javascript:alert(1)'}\n", "markets.url: want"},
		{"markets site with a fragment", "markets: {url: 'https://markets.example.test/#/'}\n", "markets.url: want"},
		{"markets site with credentials", "markets: {url: 'https://alice:secret@markets.example.test/'}\n", "markets.url: want"},
		{"markets views are gone", "markets:\n  views: {elder: [stock]}\n", "views"},
		{"negative idle", "dashboard:\n  idle_return: -1s\n", "idle_return: must not be negative"},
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
	c, err := Load(writeFile(t, withSource+"client:\n  hidden_disconnect: 2m\n  locale: zh-CN\n  up_color: red\n  translations: {en: {Home: House}}\nmarkets: {url: 'https://markets.example.test/'}\ndetails:\n  bars: {contract: homedash.bars, connection: producer, path: '/{key}'}\ndashboard:\n  title: Home\n  pages:\n  - widgets:\n    - type: metric\n      size: small\n      phone_order: 3\n      options: {precision: 2}\n      bindings:\n        value: {source: m, path: /qqq}\n"))
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(c.Public())
	want := `{"client":{"hidden_disconnect":120,"locale":"zh-CN","up_color":"red","translations":{"en":{"Home":"House"}}},"sources":{"m":{"contract":"homedash.quote"}},"details":{"bars":{"contract":"homedash.bars","refresh":3600}},"markets":{"url":"https://markets.example.test/"},"dashboard":{"title":"Home","pages":[{"widgets":[{"type":"metric","size":"small","phone_order":3,"options":{"precision":2},"bindings":{"value":{"source":"m","path":"/qqq"}}}]}],"idle_return":60}}`
	if string(b) != want {
		t.Fatalf("got  %s\nwant %s", b, want)
	}
	if strings.Contains(string(b), "producer") {
		t.Fatal("public config leaks a connection")
	}
}

func TestPageFitVectors(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/page-fit/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Cases []struct {
			Sizes []string
			Fits  bool
		}
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	sizes, err := contracts.WidgetSizes()
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range v.Cases {
		var page Page
		for _, s := range c.Sizes {
			page.Widgets = append(page.Widgets, Widget{Size: s})
		}
		if fits := PageUse(sizes, page) <= sizes.Capacity(); fits != c.Fits {
			t.Errorf("%v: fits %v, want %v", c.Sizes, fits, c.Fits)
		}
	}
}

// TestPublicDurations: browsers hold no default of their own, so the public
// configuration always carries the durations they act on.
func TestPublicDurations(t *testing.T) {
	c := Config{Details: map[string]Detail{"bars": {}, "ticks": {Refresh: 5 * time.Minute}}}
	p := c.Public()
	if p.Client.HiddenDisconnect != 300 || p.Details["bars"].Refresh != 3600 || p.Details["ticks"].Refresh != 300 {
		t.Fatalf("got %+v, %+v", p.Client, p.Details)
	}
}
