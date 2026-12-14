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

// Permit the exact import map emitted inside the embedded host page.
func scriptPolicy(static fs.FS) string {
	policy := "default-src 'self'; frame-ancestors 'none'; script-src 'self'"
	if static == nil {
		return policy
	}
	index, err := fs.ReadFile(static, "index.html")
	if err != nil {
		return policy
	}
	_, rest, ok := strings.Cut(string(index), `<script type="importmap">`)
	if !ok {
		return policy
	}
	body, _, ok := strings.Cut(rest, "</script>")
	if !ok {
		return policy
	}
	digest := sha256.Sum256([]byte(body))
	return policy + " 'sha256-" + base64.StdEncoding.EncodeToString(digest[:]) + "'"
}
