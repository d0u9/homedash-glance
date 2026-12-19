// Package app is the composition root: it loads the configuration, builds
// the modules and owns startup and shutdown.
package app

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"runtime/debug"
	"slices"
	"time"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/config"
	"github.com/d0u9/homedash-glance/internal/data"
	"github.com/d0u9/homedash-glance/internal/plugin"
	"github.com/d0u9/homedash-glance/internal/transport/httpapi"
	"github.com/d0u9/homedash-glance/web"
)

const shutdownTimeout = 10 * time.Second

// Service is everything startup builds before it serves.
type Service struct {
	cfg     config.Config
	built   builtSources
	plugins plugin.Catalog
	log     *slog.Logger
	assets  string // resolved assets_dir; empty when none
}

// prepare loads and checks the configuration and builds the sources. It
// does no network I/O. Run and Check both go through it, so check refuses
// exactly what startup refuses.
func prepare(configPath string) (Service, error) {
	reg, err := contracts.NewRegistry(contracts.Files)
	if err != nil {
		return Service{}, err
	}
	cfg, err := config.LoadWithRegistry(configPath, reg)
	if err != nil {
		return Service{}, err
	}
	conns, err := resolveConnections(cfg)
	if err != nil {
		return Service{}, err
	}
	log := newLogger(cfg.Log, os.Stderr)
	dirs := dirs{mappings: configRelative(configPath, cfg.MappingsDir), assets: configRelative(configPath, cfg.AssetsDir)}
	if err := checkDirs(map[string]string{"mappings_dir": dirs.mappings, "assets_dir": dirs.assets}); err != nil {
		return Service{}, err
	}
	pluginRoot := configRelative(configPath, cfg.PluginsDir)
	if err := separatePlugins(dirs.assets, pluginRoot); err != nil {
		return Service{}, err
	}
	dirs.plugins, err = plugin.Load(pluginRoot, reg)
	if err != nil {
		return Service{}, err
	}
	reg = maps.Clone(reg)
	maps.Copy(reg, dirs.plugins.Kinds())
	known := func(kind string) bool {
		_, ok := reg.Version(kind)
		return ok || dirs.plugins.Rejected(kind)
	}
	if err := cfg.ValidateKinds(known); err != nil {
		return Service{}, fmt.Errorf("%s: %w", configPath, err)
	}
	built, err := buildSources(cfg, conns, reg, dirs, log)
	if err != nil {
		return Service{}, err
	}
	return Service{cfg: cfg, built: built, plugins: dirs.plugins, log: log, assets: dirs.assets}, nil
}

// Check reports whether the configuration would start, and how many
// sources it declares, without serving.
func Check(configPath string) (int, []plugin.Status, error) {
	p, err := prepare(configPath)
	if err != nil {
		return 0, nil, err
	}
	return len(p.built.specs), p.plugins.Statuses(), nil
}

// Run serves until ctx is cancelled or the server fails.
func Run(ctx context.Context, configPath string) error {
	p, err := prepare(configPath)
	if err != nil {
		return err
	}
	cfg, built, log := p.cfg, p.built, p.log
	assets, closeAssets, err := assetsFS(p.assets)
	if err != nil {
		return err
	}
	defer closeAssets()
	debug.SetMemoryLimit(cfg.Server.MemoryLimitBytes())
	svc := data.NewService(built.specs, log)
	runCtx, stopRun := context.WithCancel(ctx)
	defer stopRun()
	schedulerDone := make(chan struct{})
	go func() { svc.Run(runCtx); close(schedulerDone) }()
	srv := httpapi.New(svc, httpapi.Options{
		Listen:       cfg.Server.Listen,
		AllowedHosts: cfg.Server.AllowedHosts,
		Heartbeat:    cfg.Server.HeartbeatInterval(),
		MaxClients:   cfg.Server.ClientLimit(),
		BuildID:      buildID(),
		PublicConfig: cfg.Public(),
		Static:       web.Files(),
		Routes:       cfg.Dashboard.RouteNames(),
		Plugins:      p.plugins,
		WebSub:       built.callbacks,
		Details:      data.NewDetails(built.details, log),
		Assets:       assets,
		Log:          log,
	})
	log.Info("starting", "listen", cfg.Server.Listen, "allowed_hosts", cfg.Server.AllowedHosts,
		"sources", len(built.specs), "build_id", buildID())

	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	select {
	case err := <-errc:
		svc.Close()
		return err
	case <-ctx.Done():
	}

	// Close the core first so SSE streams end; Shutdown then finds no
	// long-lived handlers to wait for (architecture §10).
	log.Info("shutting down")
	svc.Close()
	stopRun()
	<-schedulerDone
	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		return err
	}
	if err := <-errc; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

// configRelative resolves a configured directory: a relative path is
// relative to the configuration file.
func configRelative(configPath, dir string) string {
	if dir == "" || filepath.IsAbs(dir) {
		return dir
	}
	return filepath.Join(filepath.Dir(configPath), dir)
}

// checkDirs fails when a configured directory is not one, so a wrong path
// stops startup and check instead of failing sources one by one later.
func checkDirs(byKey map[string]string) error {
	for _, key := range slices.Sorted(maps.Keys(byKey)) {
		if dir := byKey[key]; dir != "" {
			if info, err := os.Stat(dir); err != nil || !info.IsDir() {
				return fmt.Errorf("%s: %s is not a directory", key, dir)
			}
		}
	}
	return nil
}

// assetsFS is the assets directory for the HTTP layer, or nil without one.
func assetsFS(dir string) (fs.FS, func() error, error) {
	if dir == "" {
		return nil, func() error { return nil }, nil
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, nil, err
	}
	return root.FS(), root.Close, nil
}

// buildID identifies this binary so browsers reload after an upgrade. It is
// the VCS revision Go records at build time, marked when the tree was dirty.
func buildID() string {
	info, ok := debug.ReadBuildInfo()
	if !ok {
		return "unknown"
	}
	var rev, modified string
	for _, s := range info.Settings {
		switch s.Key {
		case "vcs.revision":
			rev = s.Value
		case "vcs.modified":
			modified = s.Value
		}
	}
	if rev == "" {
		return "dev"
	}
	if modified == "true" {
		return rev + "-dirty"
	}
	return rev
}

// Prevent /files from exposing contracts, source and jq programs.
func separatePlugins(assets, plugins string) error {
	if assets == "" || plugins == "" {
		return nil
	}
	real := func(dir string) (string, error) {
		abs, err := filepath.Abs(dir)
		if err != nil {
			return "", err
		}
		return filepath.EvalSymlinks(abs)
	}
	a, err := real(assets)
	if err != nil {
		return err
	}
	p, err := real(plugins)
	if err != nil {
		return err
	}
	for _, pair := range [][2]string{{a, p}, {p, a}} {
		rel, err := filepath.Rel(pair[0], pair[1])
		if err == nil && filepath.IsLocal(rel) {
			return errors.New("plugins_dir and assets_dir must not overlap")
		}
	}
	return nil
}
