package app

import (
	"fmt"
	"maps"
	"net/http"
	"os"
	"slices"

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

// buildSources turns configured sources into core specs.
func buildSources(cfg config.Config, conns map[string]connection) ([]data.SourceSpec, error) {
	var specs []data.SourceSpec
	for _, id := range slices.Sorted(maps.Keys(cfg.Sources)) {
		src := cfg.Sources[id]
		conn := conns[src.Pull.Connection]
		fetcher, err := httpfetch.New(conn.client, conn.baseURL, src.Pull.Path, conn.token)
		if err != nil {
			return nil, fmt.Errorf("sources.%s.pull: %w", id, err)
		}
		fields := data.AllFields()
		if !src.Fields.All {
			if fields, err = data.FieldMap(src.Fields.Map); err != nil {
				return nil, fmt.Errorf("sources.%s.fields: %w", id, err)
			}
		}
		specs = append(specs, data.SourceSpec{
			ID:       id,
			Fetcher:  fetcher,
			Interval: src.Pull.Interval,
			Timeout:  src.Pull.TimeoutOrDefault(),
			TTL:      src.EffectiveTTL(),
			Fields:   fields,
		})
	}
	return specs, nil
}
