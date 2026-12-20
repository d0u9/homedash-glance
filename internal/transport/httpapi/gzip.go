package httpapi

import (
	"compress/gzip"
	"io"
	"net/http"
	"strings"
)

// compressed writes a large body gzipped when the client accepts it: an
// instrument's whole history is megabytes of digits. It sets the headers
// that depend on the encoding.
func compressed(w http.ResponseWriter, r *http.Request, write func(io.Writer) error) error {
	w.Header().Add("Vary", "Accept-Encoding")
	if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		return write(w)
	}
	w.Header().Set("Content-Encoding", "gzip")
	zw, err := gzip.NewWriterLevel(w, gzip.BestSpeed)
	if err != nil {
		return err
	}
	if err := write(zw); err != nil {
		return err
	}
	return zw.Close()
}
