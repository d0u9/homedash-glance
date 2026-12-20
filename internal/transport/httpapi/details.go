package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

// details answers GET /api/v1/details/{name}/{key} with the same shape as
// a source in the snapshot: a sample, or the error that kept it out. The
// ETag is the data_version, so a browser revalidates with If-None-Match.
func (a *api) details(w http.ResponseWriter, r *http.Request) {
	sample, err := a.opts.Details.Get(r.Context(), r.PathValue("name"), r.PathValue("key"))
	if errors.Is(err, data.ErrNoDetail) {
		a.notFoundJSON(w, r)
		return
	}
	h := w.Header()
	h.Set("Content-Type", "application/json")
	h.Set("Cache-Control", "no-cache")
	var ae *data.AcquisitionError
	switch {
	case errors.As(err, &ae):
		w.WriteHeader(http.StatusBadGateway)
		a.delivered(json.NewEncoder(w).Encode(toSourceDTO(data.SourceState{LastError: ae})))
		return
	case err != nil: // the browser went away or the request timed out
		w.WriteHeader(http.StatusGatewayTimeout)
		a.delivered(json.NewEncoder(w).Encode(toSourceDTO(data.SourceState{LastError: &data.AcquisitionError{
			Code: data.CodeTimeout, Message: "request timed out", At: time.Now(),
		}})))
		return
	}
	etag := `"` + sample.DataVersion + `"`
	h.Set("ETag", etag)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	a.delivered(compressed(w, r, func(out io.Writer) error {
		return json.NewEncoder(out).Encode(toSourceDTO(data.SourceState{Current: sample}))
	}))
}
