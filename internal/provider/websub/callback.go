package websub

import (
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

// ServeVerify answers the hub's verification request. It echoes the
// challenge only for the subscription this watcher is waiting on.
func (w *Watcher) ServeVerify(rw http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if q.Get("hub.mode") != "subscribe" || q.Get("hub.topic") != w.cfg.TopicURL || q.Get("hub.challenge") == "" {
		http.NotFound(rw, r)
		return
	}
	lease := w.cfg.Lease
	if n, err := strconv.Atoi(q.Get("hub.lease_seconds")); err == nil && n > 0 {
		lease = time.Duration(n) * time.Second
	}
	if !w.confirm(lease) {
		http.NotFound(rw, r)
		return
	}
	rw.Header().Set("Content-Type", "text/plain")
	_, _ = rw.Write([]byte(q.Get("hub.challenge")))
}

// confirm makes the pending subscription current.
func (w *Watcher) confirm(lease time.Duration) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	p := w.pending
	if p == nil {
		return false
	}
	w.pending = nil
	if p.secret != w.secret {
		w.needGet = true // a new subscription; renewals keep the secret
	}
	w.secret = p.secret
	w.leaseUntil = time.Now().Add(lease)
	p.verified <- lease
	return true
}

// ServePush accepts a signed push. Bad signatures get 401; a body the
// accept path rejects gets 400; stale versions are dropped with 204.
func (w *Watcher) ServePush(rw http.ResponseWriter, r *http.Request) {
	body, err := readLimited(r.Body)
	if err != nil {
		http.Error(rw, "body too large", http.StatusRequestEntityTooLarge)
		return
	}
	w.mu.Lock()
	secret, sink := w.secret, w.sink
	w.mu.Unlock()
	if sink == nil || !verifySignature(r.Header, body, secret, time.Now()) {
		slog.Debug("websub push rejected: signature", "topic", w.cfg.TopicURL)
		http.Error(rw, "bad signature", http.StatusUnauthorized)
		return
	}
	if err := sink.Accept(data.Sample{Payload: body}); err != nil {
		http.Error(rw, "rejected", http.StatusBadRequest)
		return
	}
	rw.WriteHeader(http.StatusNoContent)
}
