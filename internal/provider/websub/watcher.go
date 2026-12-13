// Package websub implements homedash.websub v1 subscriptions and signed
// pushes (architecture §5).
package websub

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/data"
)

const (
	requestTimeout = 10 * time.Second
	verifyTimeout  = 30 * time.Second
	renewFraction  = 0.8
)

// Config is one resolved WebSub source.
type Config struct {
	Client      *http.Client
	Token       string
	HubURL      string
	TopicURL    string
	CallbackURL string
	Lease       time.Duration
	Resync      time.Duration
}

// Watcher implements data.Watcher for one topic. Subscription state
// outlives each Run, so pushes before the lease expires are still accepted
// and a returning client renews instead of re-reading.
type Watcher struct {
	cfg           Config
	bounds        contracts.LeaseBounds
	verifyTimeout time.Duration

	mu         sync.Mutex
	sink       data.Sink
	secret     string    // secret of the verified subscription
	leaseUntil time.Time // zero until verified
	pending    *pending  // subscribe request awaiting verification
	needGet    bool      // a new subscription needs its initial GET
}

type pending struct {
	requestID string
	deadline  time.Time
	initial   bool
	ctx       context.Context
	secret    string
	verified  chan time.Time // absolute renewal deadline
}

// New returns a watcher. It makes no request.
func New(cfg Config) (*Watcher, error) {
	bounds, err := contracts.WebSubLease()
	if err != nil {
		return nil, err
	}
	return &Watcher{cfg: cfg, bounds: bounds, verifyTimeout: verifyTimeout}, nil
}

// Run subscribes (or renews), reads the topic after a new subscription,
// renews at 80% of the lease and re-reads every Resync.
func (w *Watcher) Run(ctx context.Context, sink data.Sink) error {
	w.mu.Lock()
	w.sink = sink
	w.mu.Unlock()
	resync := time.NewTicker(w.cfg.Resync)
	defer resync.Stop()
	for {
		renewAt, err := w.subscribe(ctx)
		if err != nil {
			return err
		}
		if w.takeNeedGet() {
			if err := w.get(ctx, sink); err != nil {
				w.setNeedGet() // retry the initial read on the next run
				return err
			}
		}
		renew := time.NewTimer(time.Until(renewAt))
		if done := w.waitRenew(ctx, renew, resync, sink); done {
			renew.Stop()
			return nil
		}
	}
}

// waitRenew serves resync reads until the renew timer fires (false) or
// ctx is cancelled (true).
func (w *Watcher) waitRenew(ctx context.Context, renew *time.Timer, resync *time.Ticker, sink data.Sink) bool {
	for {
		select {
		case <-ctx.Done():
			return true
		case <-renew.C:
			return false
		case <-resync.C:
			if err := w.get(ctx, sink); err != nil {
				slog.Warn("websub resync failed", "topic", w.cfg.TopicURL, "err", err)
			}
		}
	}
}

// subscribe sends a subscribe request and waits for verification. A
// still-valid lease keeps its secret (a renewal); otherwise a new secret
// is made and the initial GET is due.
func (w *Watcher) subscribe(ctx context.Context) (time.Time, error) {
	p := w.startPending(ctx)
	form := url.Values{
		"hub.request_id":    {p.requestID},
		"hub.mode":          {"subscribe"},
		"hub.topic":         {w.cfg.TopicURL},
		"hub.callback":      {w.cfg.CallbackURL},
		"hub.lease_seconds": {strconv.Itoa(int(w.cfg.Lease / time.Second))},
		"hub.secret":        {p.secret},
	}
	if err := w.postHub(ctx, form, p); err != nil {
		w.clearPending(p)
		return time.Time{}, err
	}
	timer := time.NewTimer(time.Until(p.deadline))
	defer timer.Stop()
	select {
	case at := <-p.verified:
		return at, nil
	case <-timer.C:
		w.clearPending(p)
		// A confirmation committed under the lock before the deadline wins.
		select {
		case at := <-p.verified:
			return at, nil
		default:
		}
		return time.Time{}, &data.AcquisitionError{Code: data.CodeSubscribeFailed, Message: "hub did not verify the subscription"}
	case <-ctx.Done():
		w.clearPending(p)
		return time.Time{}, ctx.Err()
	}
}

func (w *Watcher) startPending(ctx context.Context) *pending {
	w.mu.Lock()
	defer w.mu.Unlock()
	secret := w.secret
	initial := !time.Now().Before(w.leaseUntil)
	if initial {
		secret = randomHex()
	}
	p := &pending{initial: initial, ctx: ctx, requestID: randomHex(), secret: secret, verified: make(chan time.Time, 1)}
	if ctx.Err() == nil {
		w.pending = p
	}
	return p
}

func (w *Watcher) clearPending(p *pending) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.pending == p {
		w.pending = nil
	}
}

func (w *Watcher) takeNeedGet() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	need := w.needGet
	w.needGet = false
	return need
}

func (w *Watcher) setNeedGet() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.needGet = true
}

func (w *Watcher) postHub(ctx context.Context, form url.Values, p *pending) error {
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, w.cfg.HubURL, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	w.authorize(req)
	resp, err := w.cfg.Client.Do(req)
	if err != nil {
		return &data.AcquisitionError{Code: data.CodeSubscribeFailed, Message: "hub unreachable"}
	}
	defer resp.Body.Close()
	deadline := time.Now().Add(w.verifyTimeout)
	w.mu.Lock()
	p.deadline = deadline
	w.mu.Unlock()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return &data.AcquisitionError{Code: data.CodeSubscribeFailed, Message: fmt.Sprintf("hub status %d", resp.StatusCode)}
	}
	return nil
}

// get reads the topic and submits it.
func (w *Watcher) get(ctx context.Context, sink data.Sink) error {
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, w.cfg.TopicURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	w.authorize(req)
	resp, err := w.cfg.Client.Do(req)
	if err != nil {
		return &data.AcquisitionError{Code: data.CodeUnreachable, Message: "topic unreachable"}
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return &data.AcquisitionError{Code: data.CodeHTTPStatus, Message: fmt.Sprintf("status %d", resp.StatusCode)}
	}
	body, err := readLimited(resp.Body)
	if err != nil {
		return err
	}
	return sink.Accept(data.Sample{Payload: body})
}

func (w *Watcher) authorize(req *http.Request) {
	if w.cfg.Token != "" {
		req.Header.Set("Authorization", "Bearer "+w.cfg.Token)
	}
}

func readLimited(r io.Reader) ([]byte, error) {
	body, err := io.ReadAll(io.LimitReader(r, data.MaxEntryBytes+1))
	if err != nil {
		return nil, &data.AcquisitionError{Code: data.CodeUnreachable, Message: "reading the body failed"}
	}
	if len(body) > data.MaxEntryBytes {
		return nil, &data.AcquisitionError{Code: data.CodeTooLarge, Message: "body exceeds the size limit"}
	}
	return body, nil
}

func randomHex() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b) // crypto/rand.Read never fails
	return hex.EncodeToString(b)
}
