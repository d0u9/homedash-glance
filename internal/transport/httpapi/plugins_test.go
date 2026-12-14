package httpapi

import (
	"crypto/sha256"
	"encoding/base64"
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

func TestScriptPolicyHashesInlineScripts(t *testing.T) {
	page := `<script type="importmap">{}</script><script type="module" src="/a.js"></script>` +
		`<script type="module">x()</script><script nomodule src="/b.js"></script>`
	got := scriptPolicy(fstest.MapFS{"index.html": {Data: []byte(page)}, "legacy/index.html": {Data: []byte("<script>y()</script>")}})
	for _, body := range []string{"{}", "x()", "y()"} {
		digest := sha256.Sum256([]byte(body))
		if !strings.Contains(got, "'sha256-"+base64.StdEncoding.EncodeToString(digest[:])+"'") {
			t.Errorf("no hash for %q in %s", body, got)
		}
	}
	if strings.Count(got, "sha256-") != 3 {
		t.Errorf("want exactly the three inline scripts: %s", got)
	}
}

func TestRoutesServeLegacyPage(t *testing.T) {
	static := fstest.MapFS{"index.html": {Data: []byte("main page")}, "legacy/index.html": {Data: []byte("host page")}}
	h := New(data.NewService(nil, slog.New(slog.DiscardHandler)), Options{AllowedHosts: []string{"example.test"}, Static: static, Routes: []string{"tv"}}).Handler
	for p, want := range map[string]string{"/tv": "host page", "/": "main page", "/radio": "404 page not found\n"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "http://example.test"+p, nil))
		if rec.Body.String() != want {
			t.Errorf("%s: %d %q", p, rec.Code, rec.Body.String())
		}
	}
}
