package app

import (
	"fmt"
	"maps"
	"net/http"
	"os"
	"slices"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/config"
	"github.com/d0u9/homedash-glance/internal/data"
	"github.com/d0u9/homedash-glance/internal/provider/httpfetch"
)

// connection is a Connection resolved for use: its shared client and token.
type connection struct {
	baseURL string
	token   string
	client  *http.Client
}

// resolveConnections reads credentials from the environment. A named
// variable that is unset fails startup.
func resolveConnections(cfg config.Config) (map[string]connection, error) {
	out := make(map[string]connection, len(cfg.Connections))
	for name, c := range cfg.Connections {
		var token string
		if c.BearerTokenEnv != "" {
			v, ok := os.LookupEnv(c.BearerTokenEnv)
			if !ok {
				return nil, fmt.Errorf("connections.%s.bearer_token_env: %s is not set", name, c.BearerTokenEnv)
			}
			token = v
		}
		out[name] = connection{baseURL: c.BaseURL, token: token, client: httpfetch.NewClient()}
	}
	return out, nil
}

// buildSources turns configured sources into core specs. Every source's
// contract must be a source kind this build implements.
func buildSources(cfg config.Config, conns map[string]connection, reg contracts.Registry) ([]data.SourceSpec, error) {
	var specs []data.SourceSpec
	for _, id := range slices.Sorted(maps.Keys(cfg.Sources)) {
		src := cfg.Sources[id]
		version, ok := reg.Version(src.Contract)
		if !ok {
			return nil, fmt.Errorf("sources.%s.contract: %s is not a kind this build implements", id, src.Contract)
		}
		conn := conns[src.Pull.Connection]
		u, err := config.ResolveURL(conn.baseURL, src.Pull.Path)
		if err != nil {
			return nil, fmt.Errorf("sources.%s.pull: %w", id, err)
		}
		specs = append(specs, data.SourceSpec{
			ID:              id,
			Fetcher:         httpfetch.New(conn.client, u, conn.token),
			Interval:        src.Pull.Interval,
			Timeout:         src.Pull.TimeoutOrDefault(),
			Contract:        src.Contract,
			ContractVersion: version,
			Validator:       reg,
		})
	}
	return specs, nil
}
