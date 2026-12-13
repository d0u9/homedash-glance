// Command homedash-glance serves the live home dashboard.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"github.com/d0u9/homedash-glance/internal/app"
)

func main() {
	configPath := flag.String("config", "", "path to the YAML configuration file (required)")
	flag.Parse()
	if *configPath == "" {
		fmt.Fprintln(os.Stderr, "homedash-glance: -config is required")
		flag.Usage()
		os.Exit(2)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := app.Run(ctx, *configPath); err != nil {
		fmt.Fprintln(os.Stderr, "homedash-glance:", err)
		os.Exit(1)
	}
}
