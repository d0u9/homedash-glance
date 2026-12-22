package app

import (
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"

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
	callbacks map[string]httpapi.WebSubCallback // by httpapi.CallbackPath
	details   []data.DetailSpec
}

// dirs are the resolved deployment directories the sources read.
type dirs struct {
	mappings, assets string
	plugins          plugin.Catalog
}

// buildSources turns configured sources into core specs. Config.ValidateKinds
// has checked every contract.
func buildSources(cfg config.Config, conns map[string]connection, reg contracts.Registry, d dirs, log *slog.Logger) (builtSources, error) {
	out := builtSources{callbacks: map[string]httpapi.WebSubCallback{}}
	for _, id := range slices.Sorted(maps.Keys(cfg.Sources)) {
		src := cfg.Sources[id]
		version, ok := reg.Version(src.Contract)
		owner, _, _ := src.Mapping.RecipeOwner()
		if (!ok && d.plugins.Rejected(src.Contract)) || d.plugins.Rejected(owner) {
			continue
		}
		spec := data.SourceSpec{ID: id, Contract: src.Contract, ContractVersion: version, Validator: reg}
		if src.Mapping != "" {
			m, err := d.loadMapping(src.Mapping)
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
			if err := out.addWatchers(&spec, cfg, conns, *src.WebSub, log); err != nil {
				return builtSources{}, err
			}
		default:
			conn := conns[src.Pull.Connection]
			u, err := config.ResolveURL(conn.baseURL, src.Pull.Path)
			if err != nil {
				return builtSources{}, fmt.Errorf("sources.%s.pull: %w", id, err)
			}
			spec.Fetcher = httpfetch.New(conn.client, u, conn.token)
			spec.Interval, spec.Timeout = src.Pull.Interval, src.Pull.TimeoutOrDefault()
		}
		out.specs = append(out.specs, spec)
	}
	details, err := buildDetails(cfg, conns, reg, d)
	out.details = details
	return out, err
}

// buildDetails turns configured details into core specs. Each key's URL
// is the path with {key} replaced, resolved against the connection.
func buildDetails(cfg config.Config, conns map[string]connection, reg contracts.Registry, dirs dirs) ([]data.DetailSpec, error) {
	var out []data.DetailSpec
	for _, name := range slices.Sorted(maps.Keys(cfg.Details)) {
		d := cfg.Details[name]
		c, ok := reg[d.Contract]
		if !ok {
			return nil, fmt.Errorf("details.%s.contract: %s is not a contract this build implements", name, d.Contract)
		}
		if owner, _, _ := d.Mapping.RecipeOwner(); dirs.plugins.Rejected(owner) {
			continue
		}
		var mapper data.Mapper
		if d.Mapping != "" {
			m, err := dirs.loadMapping(d.Mapping)
			if err != nil {
				return nil, fmt.Errorf("details.%s.mapping: %w", name, err)
			}
			mapper = m
		}
		conn := conns[d.Connection]
		if _, err := config.ResolveURL(conn.baseURL, d.Path); err != nil {
			return nil, fmt.Errorf("details.%s.path: %w", name, err)
		}
		out = append(out, data.DetailSpec{
			Name: name, Mapper: mapper,
			FetcherFor: func(key string) data.Fetcher {
				// Cannot fail: the path resolved above, and the key is escaped.
				u, _ := config.ResolveURL(conn.baseURL, strings.Replace(d.Path, config.DetailKey, url.PathEscape(key), 1))
				return httpfetch.New(conn.client, u, conn.token)
			},
			Timeout: d.TimeoutOrDefault(), Refresh: d.RefreshOrDefault(), CacheBytes: d.CacheBytes(),
			Contract: d.Contract, ContractVersion: c.Spec.Version, Validator: reg,
		})
	}
	return out, nil
}

// addWatchers gives spec one subscription per topic and routes the callback
// of each.
func (b *builtSources) addWatchers(spec *data.SourceSpec, cfg config.Config, conns map[string]connection, ws config.WebSub, log *slog.Logger) error {
	build := func(input, topic string) (data.Watcher, error) {
		path := httpapi.CallbackPath(spec.ID, input)
		w, err := buildWatcher(cfg, conns[ws.Connection], ws, topic, path, log)
		if err != nil {
			return nil, fmt.Errorf("sources.%s.websub: %w", spec.ID, err)
		}
		b.callbacks[path] = w
		return w, nil
	}
	var err error
	if len(ws.Topics) == 0 {
		spec.Watcher, err = build("", ws.Topic)
		return err
	}
	spec.Inputs = make(map[string]data.Watcher, len(ws.Topics))
	for input, topic := range ws.Topics {
		if spec.Inputs[input], err = build(input, topic); err != nil {
			return err
		}
	}
	return nil
}

func buildWatcher(cfg config.Config, conn connection, ws config.WebSub, topicPath, callbackPath string, log *slog.Logger) (*websub.Watcher, error) {
	hub, err1 := config.ResolveURL(conn.baseURL, ws.Hub)
	topic, err2 := config.ResolveURL(conn.baseURL, topicPath)
	callback, err3 := config.ResolveURL(cfg.Server.CallbackBase, callbackPath)
	if err := errors.Join(err1, err2, err3); err != nil {
		return nil, err
	}
	return websub.New(websub.Config{
		Client: conn.client, Token: conn.token,
		HubURL: hub, TopicURL: topic, CallbackURL: callback,
		Lease: ws.LeaseOrDefault(), Resync: ws.ResyncOrDefault(), Log: log,
	})
}
