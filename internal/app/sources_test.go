package app

import (
	"log/slog"
	"testing"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/config"
	"github.com/d0u9/homedash-glance/internal/provider/file"
	"github.com/d0u9/homedash-glance/internal/provider/httpfetch"
)

func TestFetchers(t *testing.T) {
	reg, err := contracts.NewRegistry(contracts.Files)
	if err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{Sources: map[string]config.Source{
		"a": {Contract: "homedash.layout", File: &config.File{Name: "layout.json"}},
		"b": {Contract: "homedash.sensor", Pull: &config.Pull{Connection: "example", Path: "/data"}},
	}}
	b, err := buildSources(cfg, map[string]connection{"example": {baseURL: "https://dash.example.test"}}, reg, dirs{}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := b.specs[0].Fetcher.(*file.Fetcher); !ok {
		t.Fatal("file source")
	}
	if _, ok := b.specs[1].Fetcher.(*httpfetch.Fetcher); !ok {
		t.Fatal("HTTP source")
	}
}
