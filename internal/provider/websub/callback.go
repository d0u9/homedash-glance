package websub

import (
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
	lease, ok := w.grant(q.Get("hub.lease_seconds"))
	if !ok || !w.confirm(q.Get("hub.request_id"), lease) {
		http.NotFound(rw, r)
		return
	}
	rw.Header().Set("Content-Type", "text/plain")
	if _, err := rw.Write([]byte(q.Get("hub.challenge"))); err != nil {
		// The hub may not push; the resync still reads the topic.
		w.cfg.Log.Warn("websub challenge not delivered", "topic", w.cfg.TopicURL)
	}
}

// grant decodes a granted lease: canonical decimal seconds within the
// contract's bounds.
func (w *Watcher) grant(raw string) (time.Duration, bool) {
	n, err := strconv.Atoi(raw)
	if err != nil || strconv.Itoa(n) != raw || n < w.bounds.Minimum || n > w.bounds.Maximum {
		return 0, false
	}
	return time.Duration(n) * time.Second, true
}

// confirm makes the pending subscription current.
func (w *Watcher) confirm(id string, lease time.Duration) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	p := w.pending
	now := time.Now()
	if p == nil || p.requestID != id || p.ctx.Err() != nil || (!p.deadline.IsZero() && !now.Before(p.deadline)) {
		return false
	}
	w.pending = nil
	if p.initial {
		w.needGet = true // a new subscription; renewals keep the secret
	}
	w.secret = p.secret
	w.leaseUntil = now.Add(lease)
	p.verified <- now.Add(time.Duration(float64(lease) * renewFraction))
	return true
}

// ServePush accepts a signed push. Bad signatures get 401; a body the
// accept path rejects gets 400 and the topic is read again later; stale
// versions are dropped with 204.
func (w *Watcher) ServePush(rw http.ResponseWriter, r *http.Request) {
	body, err := readLimited(r.Body)
	if err != nil {
		http.Error(rw, "body too large", http.StatusRequestEntityTooLarge)
		return
	}
	w.mu.Lock()
	secret, sink, until := w.secret, w.sink, w.leaseUntil
	w.mu.Unlock()
	now := time.Now()
	if sink == nil || !now.Before(until) || !verifySignature(r.Header, body, secret, now) {
		w.cfg.Log.Debug("websub push rejected: signature", "topic", w.cfg.TopicURL)
		http.Error(rw, "bad signature", http.StatusUnauthorized)
		return
	}
	if err := sink.Accept(data.Sample{Payload: body}); err != nil {
		w.noteRejection(err)
		http.Error(rw, "rejected", http.StatusBadRequest)
		return
	}
	w.noteAccepted()
	rw.WriteHeader(http.StatusNoContent)
}
