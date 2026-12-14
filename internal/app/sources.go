package app

import (
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/config"
	"github.com/d0u9/homedash-glance/internal/data"
	"github.com/d0u9/homedash-glance/internal/plugin"
	"github.com/d0u9/homedash-glance/internal/provider/file"
	"github.com/d0u9/homedash-glance/internal/provider/httpfetch"
	"github.com/d0u9/homedash-glance/internal/provider/websub"
	"github.com/d0u9/homedash-glance/internal/transport/httpapi"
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

// builtSources is the core specs plus the WebSub callbacks to route.
type builtSources struct {
	specs     []data.SourceSpec
	callbacks map[string]httpapi.WebSubCallback
}

// dirs are the resolved deployment directories the sources read.
type dirs struct {
	mappings, assets string
	plugins          plugin.Catalog
}

// buildSources turns configured sources into core specs. Every source's
// contract must be a source kind this build implements.
func buildSources(cfg config.Config, conns map[string]connection, reg contracts.Registry, d dirs) (builtSources, error) {
	out := builtSources{callbacks: map[string]httpapi.WebSubCallback{}}
	for _, id := range slices.Sorted(maps.Keys(cfg.Sources)) {
		src := cfg.Sources[id]
		version, ok := reg.Version(src.Contract)
		owner, _, _ := src.RecipeOwner()
		if (!ok && d.plugins.Rejected(src.Contract)) || d.plugins.Rejected(owner) {
			continue
		}
		if !ok {
			return builtSources{}, fmt.Errorf("sources.%s.contract: %s is not a kind this build implements", id, src.Contract)
		}
		spec := data.SourceSpec{ID: id, Contract: src.Contract, ContractVersion: version, Validator: reg}
		if src.Mapping != "" {
			m, err := d.loadMapping(src)
			if err != nil {
				return builtSources{}, fmt.Errorf("sources.%s.mapping: %w", id, err)
			}
			spec.Mapper = m
		}
		switch {
		case src.File != nil:
			spec.Fetcher = file.New(filepath.Join(d.assets, src.File.Name), src.Contract, version)
			spec.Interval, spec.Timeout = src.File.IntervalOrDefault(), src.File.Timeout()
		case src.WebSub != nil:
			w, err := buildWatcher(cfg, conns, id, *src.WebSub)
			if err != nil {
				return builtSources{}, err
			}
			spec.Watcher = w
			out.callbacks[id] = w
		default:
			conn := conns[src.Pull.Connection]
			u, err := resolve(conn.baseURL, src.Pull.Path)
			if err != nil {
				return builtSources{}, fmt.Errorf("sources.%s.pull: %w", id, err)
			}
			spec.Fetcher = httpfetch.New(conn.client, u, conn.token)
			spec.Interval, spec.Timeout = src.Pull.Interval, src.Pull.TimeoutOrDefault()
		}
		out.specs = append(out.specs, spec)
	}
	return out, nil
}

func buildWatcher(cfg config.Config, conns map[string]connection, id string, ws config.WebSub) (*websub.Watcher, error) {
	conn := conns[ws.Connection]
	hub, err1 := resolve(conn.baseURL, ws.Hub)
	topic, err2 := resolve(conn.baseURL, ws.Topic)
	callback, err3 := resolve(cfg.Server.CallbackBase, httpapi.CallbackPath(id))
	if err := errors.Join(err1, err2, err3); err != nil {
		return nil, fmt.Errorf("sources.%s.websub: %w", id, err)
	}
	return websub.New(websub.Config{
		Client: conn.client, Token: conn.token,
		HubURL: hub, TopicURL: topic, CallbackURL: callback,
		Lease: ws.LeaseOrDefault(), Resync: ws.ResyncOrDefault(),
	})
}

// resolve joins a path (with optional query) onto a base URL.
func resolve(base, path string) (string, error) {
	b, err := url.Parse(base)
	if err != nil {
		return "", err
	}
	p, err := url.Parse(path)
	if err != nil {
		return "", err
	}
	return b.ResolveReference(p).String(), nil
}
