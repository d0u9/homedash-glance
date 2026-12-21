// Command homedash-glance serves the live home dashboard.
//
//	homedash-glance -config FILE         serve
//	homedash-glance check -config FILE   check the configuration and exit
//	homedash-glance map -mapping FILE -input FILE
//	                                     print what a mapping makes of input,
//	                                     checked against its kind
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
	if len(args) > 0 && args[0] == "map" {
		os.Exit(mapCommand(args[1:]))
	}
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

// mapCommand runs the map subcommand and returns the exit status.
func mapCommand(args []string) int {
	fs := flag.NewFlagSet("homedash-glance map", flag.ExitOnError)
	mapping := fs.String("mapping", "", "path to the jq mapping (required)")
	input := fs.String("input", "", "path to the JSON input (required)")
	_ = fs.Parse(args) // ExitOnError: it never returns an error
	if *mapping == "" || *input == "" {
		fmt.Fprintln(os.Stderr, "homedash-glance map: -mapping and -input are required")
		fs.Usage()
		return 2
	}
	in, err := os.ReadFile(*input)
	if err == nil {
		var out []byte
		if out, err = app.Map(*mapping, in); err == nil {
			fmt.Println(string(out))
			return 0
		}
	}
	fmt.Fprintln(os.Stderr, "homedash-glance map:", err)
	return 1
}
