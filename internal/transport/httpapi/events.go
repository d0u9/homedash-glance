package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"
)

// limitStreams answers 503 when every stream slot is taken. The browser
// retries with backoff, so it gets in once a slot is free.
func limitStreams(slots int, next http.HandlerFunc) http.HandlerFunc {
	open := make(chan struct{}, slots)
	return func(w http.ResponseWriter, r *http.Request) {
		select {
		case open <- struct{}{}:
			defer func() { <-open }()
			next(w, r)
		default:
			http.Error(w, "too many clients", http.StatusServiceUnavailable)
		}
	}
}

// events streams summary state over SSE (architecture §4.2, §9.1).
func (a *api) events(w http.ResponseWriter, r *http.Request) {
	sub, snap, err := a.svc.Subscribe()
	if err != nil {
		http.Error(w, "shutting down", http.StatusServiceUnavailable)
		return
	}
	defer sub.Cancel()

	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-cache")
	h.Set("X-Accel-Buffering", "no")
	rc := http.NewResponseController(w)
	send := func(event string, v any) error {
		return writeEvent(w, rc, event, v)
	}

	if send("snapshot", snapshotDTO{
		Revision:   snap.Revision,
		ServerTime: time.Now().UTC(),
		BuildID:    a.opts.BuildID,
		Config:     a.opts.PublicConfig,
		Heartbeat:  int(a.opts.Heartbeat / time.Second),
		Sources:    sourcesDTO(snap.Sources),
	}) != nil {
		return
	}

	ticker := time.NewTicker(a.opts.Heartbeat)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
			if send("heartbeat", heartbeatDTO{ServerTime: time.Now().UTC()}) != nil {
				return
			}
		case _, ok := <-sub.Notify():
			if !ok {
				return
			}
			batch := sub.Drain()
			if len(batch.Sources) == 0 {
				continue
			}
			if send("update", updateDTO{
				Revision:   batch.Revision,
				ServerTime: time.Now().UTC(),
				Sources:    sourcesDTO(batch.Sources),
			}) != nil {
				return
			}
		}
	}
}

// writeEvent writes one SSE message under its own write deadline, which
// replaces the server's WriteTimeout for this long-lived response.
func writeEvent(w http.ResponseWriter, rc *http.ResponseController, event string, v any) error {
	payload, err := json.Marshal(v)
	if err != nil {
		return err
	}
	// A writer without deadlines keeps the server's timeout.
	if err := rc.SetWriteDeadline(time.Now().Add(writeTimeout)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return err
	}
	if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, payload); err != nil {
		return err
	}
	return rc.Flush()
}
