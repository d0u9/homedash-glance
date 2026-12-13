package app

import (
	"io"
	"log/slog"

	"github.com/d0u9/homedash-glance/internal/config"
)

// newLogger is the one place that chooses how records are written. Every
// other module takes the *slog.Logger it is given.
func newLogger(c config.Log, w io.Writer) *slog.Logger {
	opts := &slog.HandlerOptions{Level: c.Level}
	if c.Format == config.LogJSON {
		return slog.New(slog.NewJSONHandler(w, opts))
	}
	return slog.New(slog.NewTextHandler(w, opts))
}
