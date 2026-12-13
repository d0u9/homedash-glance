// Package web holds the frontend build (web/dist) embedded into the binary.
// Run `make build`, or `npm run build` in web/, before `go build`; without
// it the binary serves no page.
package web

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var dist embed.FS

// Files returns the frontend served at /.
func Files() fs.FS {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err) // the embedded directory name is fixed above
	}
	return sub
}
