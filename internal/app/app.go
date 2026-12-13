// Package app is the composition root: it loads the configuration, builds
// the modules and owns startup and shutdown.
package app

import (
	"context"
	"errors"
	"net/http"
	"os"
	"time"

	"github.com/d0u9/homedash-glance/internal/config"
	"github.com/d0u9/homedash-glance/internal/transport/httpapi"
	"github.com/d0u9/homedash-glance/web"
)

const shutdownTimeout = 10 * time.Second

// Run serves until ctx is cancelled or the server fails.
func Run(ctx context.Context, configPath string) error {
	cfg, err := config.Load(configPath)
	if err != nil {
		return err
	}
	log := newLogger(cfg.Log, os.Stderr)
	srv := httpapi.New(cfg.Server.Listen, cfg.Server.AllowedHosts, web.Files(), log)
	log.Info("starting", "listen", cfg.Server.Listen, "allowed_hosts", cfg.Server.AllowedHosts)

	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}

	log.Info("shutting down")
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
