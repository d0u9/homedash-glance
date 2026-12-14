package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"io/fs"
	"net/http"
	"strings"
	"time"

	"github.com/d0u9/homedash-glance/internal/regular"
)

func (a *api) listPlugins(w http.ResponseWriter, _ *http.Request) {
	a.writeJSON(w, a.opts.Plugins.Entries())
}

// Intercept before ServeMux cleans dot segments or redirects directories.
func (a *api) publicFiles(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if !strings.HasPrefix(p, "/files/") && !strings.HasPrefix(p, "/plugins/") {
			next.ServeHTTP(w, r)
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" {
			http.Error(w, "method not allowed", 405)
			return
		}
		prefix, name, _ := strings.Cut(p[1:], "/")
		if !fs.ValidPath(name) || name == "." || strings.ContainsAny(name, "\\\x00") || strings.Contains(strings.ToLower(r.URL.RawPath), "%2f") {
			http.NotFound(w, r)
			return
		}
		var content []byte
		var ok bool
		if prefix == "plugins" {
			content, ok = a.opts.Plugins.File(name)
		} else if a.opts.Assets != nil {
			var err error
			content, err = fs.ReadFile(regular.Tree{FS: a.opts.Assets}, name)
			ok = err == nil
		}
		if !ok {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(content))
	})
}

// The host pages: the main one, and the legacy build for old browsers
// (such as TVs) that dashboard routes serve.
const (
	mainPage   = "index.html"
	legacyPage = "legacy/index.html"
)

// Permit exactly the inline scripts of the embedded host pages: the import
// map and the legacy build's loader.
func scriptPolicy(static fs.FS) string {
	policy := "default-src 'self'; frame-ancestors 'none'; script-src 'self'"
	if static == nil {
		return policy
	}
	for _, name := range []string{mainPage, legacyPage} {
		page, err := fs.ReadFile(static, name)
		if err == nil {
			policy += inlineScriptHashes(string(page))
		}
	}
	return policy
}

// inlineScriptHashes lists a CSP hash for each inline script in a page.
func inlineScriptHashes(page string) string {
	var hashes string
	for rest := page; ; {
		var tag, body string
		var ok bool
		if _, rest, ok = strings.Cut(rest, "<script"); !ok {
			return hashes
		}
		if tag, rest, ok = strings.Cut(rest, ">"); !ok {
			return hashes
		}
		if body, rest, ok = strings.Cut(rest, "</script>"); !ok {
			return hashes
		}
		if !strings.Contains(tag, " src=") && body != "" {
			digest := sha256.Sum256([]byte(body))
			hashes += " 'sha256-" + base64.StdEncoding.EncodeToString(digest[:]) + "'"
		}
	}
}
