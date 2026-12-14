package httpapi

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/data"
	"github.com/d0u9/homedash-glance/internal/plugin"
)

func TestPluginFiles(t *testing.T) {
	dir := t.TempDir()
	for path, body := range map[string]string{
		"plugin.json": `{"id":"example","version":"1.0.0","api_version":1,"widgets":[],"kinds":[]}`,
		"index.js":    `import "./helper.js"; // import "./unused.js"`,
		"helper.js":   `export {f} from "./dep.js";`, "dep.js": "export const f=1",
		"unused.js": "export {}", "notes.txt": "private", "locales/en.json": "{}", "recipes/secret/secret.jq": ".", "recipes/secret/input.json": `{"contract":"homedash.sensor","contract_version":1,"data_version":"1","observed_at":null,"max_silence_seconds":null,"data":{"groups":[],"items":[]}}`, "kinds/example/schema.json": "{}",
	} {
		name := filepath.Join(dir, "example", path)
		if err := os.MkdirAll(filepath.Dir(name), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(name, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink("index.js", filepath.Join(dir, "example/link.js")); err != nil {
		t.Fatal(err)
	}
	reg, err := contracts.NewRegistry(contracts.Files)
	if err != nil {
		t.Fatal(err)
	}
	plugins, err := plugin.Load(dir, reg)
	if err != nil {
		t.Fatal(err)
	}
	static := fstest.MapFS{"index.html": {Data: []byte(`<script type="importmap">{}</script>`)}}
	h := New(data.NewService(nil, slog.New(slog.DiscardHandler)), Options{Plugins: plugins, Assets: os.DirFS(filepath.Join(dir, "example")), AllowedHosts: []string{"example.test"}, Static: static}).Handler
	for p, want := range map[string]int{
		"/plugins/example/index.js": 200, "/plugins/example/helper.js": 200, "/plugins/example/dep.js": 200,
		"/plugins/example/locales/en.json": 200, "/plugins/example/link.js": 404, "/files/link.js": 404,
		"/plugins/example/unused.js": 200, "/plugins/example/notes.txt": 404, "/plugins/example/": 404, "/plugins/example/locales": 404,
		"/plugins/example/recipes/secret/secret.jq": 404, "/plugins/example/kinds/example/schema.json": 404,
		"/plugins/example/plugin.json": 404, "/plugins/example/../index.js": 404, "/plugins/example/%2e%2e/index.js": 404,
		"/plugins/example/locales%2fen.json": 404, "/api/v1/plugins": 200, "/api/v1/status": 200,
	} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "http://example.test"+p, nil))
		if rec.Code != want {
			t.Errorf("%s status %d", p, rec.Code)
		}
		if !strings.Contains(rec.Header().Get("Content-Security-Policy"), "script-src 'self' 'sha256-") {
			t.Fatal("CSP")
		}
		if p == "/api/v1/plugins" {
			var list []plugin.Entry
			if json.Unmarshal(rec.Body.Bytes(), &list) != nil || len(list) != 1 || list[0].Entry != "/plugins/example/index.js" {
				t.Error(rec.Body.String())
			}
		}
	}
}
