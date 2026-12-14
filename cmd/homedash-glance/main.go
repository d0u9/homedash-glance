// Command homedash-glance serves the live home dashboard.
//
//	homedash-glance -config FILE         serve
//	homedash-glance check -config FILE   check the configuration and exit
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
	args := os.Args[1:]
	check := len(args) > 0 && args[0] == "check"
	if check {
		args = args[1:]
	}
	fs := flag.NewFlagSet("homedash-glance", flag.ExitOnError)
	configPath := fs.String("config", "", "path to the YAML configuration file (required)")
	_ = fs.Parse(args) // ExitOnError: it never returns an error
	if *configPath == "" {
		fmt.Fprintln(os.Stderr, "homedash-glance: -config is required")
		fs.Usage()
		os.Exit(2)
	}
	if check {
		n, plugins, err := app.Check(*configPath)
		if err != nil {
			fmt.Fprintln(os.Stderr, "homedash-glance:", err)
			os.Exit(1)
		}
		for _, p := range plugins {
			result := "ok"
			if p.Error != nil {
				result = *p.Error
			}
			fmt.Printf("plugin %s %s: %s\n", p.ID, p.Version, result)
		}
		fmt.Printf("ok: %d sources\n", n)
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := app.Run(ctx, *configPath); err != nil {
		fmt.Fprintln(os.Stderr, "homedash-glance:", err)
		os.Exit(1)
	}
}
