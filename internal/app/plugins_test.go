package app

import (
	"context"
	"github.com/d0u9/homedash-glance/internal/config"
	"github.com/d0u9/homedash-glance/internal/data"
	"log/slog"
	"testing"
	"testing/synctest"
)

func TestPluginFileSource(t *testing.T) {
	const demo = "../../examples/demo/config.yaml"
	n, plugins, err := Check(demo)
	if err != nil || n == 0 || len(plugins) != 1 || plugins[0].Error != nil {
		t.Fatalf("%v %+v", err, plugins)
	}
	p, err := prepare(demo)
	if err != nil {
		t.Fatal(err)
	}
	for _, spec := range p.built.specs {
		if spec.Contract != "example-clock.tick" {
			continue
		}
		synctest.Test(t, func(t *testing.T) {
			svc := data.NewService([]data.SourceSpec{spec}, slog.New(slog.DiscardHandler))
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			go svc.Run(ctx)
			sub, _, err := svc.Subscribe()
			if err != nil {
				t.Fatal(err)
			}
			defer sub.Cancel()
			<-sub.Notify()
			state := sub.Drain().Sources[spec.ID]
			if state.Current == nil {
				t.Fatalf("tick rejected: %v", state.LastError)
			}
		})
		return
	}
	t.Fatal("demo plugin source missing")
}

func TestPluginRecipe(t *testing.T) {
	p, err := prepare("../../examples/demo/config.yaml")
	if err != nil {
		t.Fatal(err)
	}
	d := dirs{plugins: p.plugins}
	m, err := d.loadMapping(config.Source{Mapping: "example-clock/tick.jq"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = m.Map([]byte(`{"sample":"9","instant":"2030-01-02T00:00:00Z"}`)); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"example-clock/unknown.jq", "other/tick.jq", "example-clock/../tick.jq"} {
		if _, err := d.loadMapping(config.Source{Mapping: name}); err == nil {
			t.Errorf("accepted %q", name)
		}
	}
}

func TestSeparatePlugins(t *testing.T) {
	for _, dirs := range [][2]string{{".", "."}, {"..", "."}, {".", ".."}} {
		if err := separatePlugins(dirs[0], dirs[1]); err == nil {
			t.Fatal("allowed files inside plugin tree")
		}
	}
}
