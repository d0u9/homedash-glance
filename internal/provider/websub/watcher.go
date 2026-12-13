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
	Log         *slog.Logger // nil: silent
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
	needGet    bool      // a new subscription, or a failure since the last read
	resyncAt   time.Time // when a read is due anyway; runs on between Runs
	rejection  error     // of a push since the last accepted body or due read

	rejected chan struct{} // capacity 1; signals rejection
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
	if cfg.Log == nil {
		cfg.Log = slog.New(slog.DiscardHandler)
	}
	return &Watcher{cfg: cfg, bounds: bounds, verifyTimeout: verifyTimeout, rejected: make(chan struct{}, 1)}, nil
}

// Run subscribes (or renews), reads the topic when a read is due, renews at
// 80% of the lease and re-reads every Resync. It fails when a request fails
// or the sink rejects a body, pushed or read; the next Run then reads the
// topic again, which is what repairs the source. A push rejected before
// another body is accepted does not fail it: the topic is only read again.
func (w *Watcher) Run(ctx context.Context, sink data.Sink) error {
	w.mu.Lock()
	w.sink = sink
	w.mu.Unlock()
	err := w.run(ctx, sink)
	if ctx.Err() != nil {
		return nil // nobody is watching: not a failure
	}
	w.setNeedGet()
	return err
}

func (w *Watcher) run(ctx context.Context, sink data.Sink) error {
	for {
		renewAt, err := w.subscribe(ctx)
		if err != nil {
			return err
		}
		for renew := false; !renew; {
			if w.takeDueGet() {
				if err := w.get(ctx, sink); err != nil {
					w.setNeedGet() // still due, also when ctx was cancelled
					return w.retryBy(err, renewAt)
				}
			}
			if renew, err = w.wait(ctx, renewAt); err != nil {
				return w.retryBy(err, renewAt)
			}
		}
	}
}

// retryBy asks for the next Run when the lease is to be renewed or, when that
// time passed during a slow read, halfway through what is left of the lease.
func (w *Watcher) retryBy(err error, renewAt time.Time) error {
	if !time.Now().Before(renewAt) {
		w.mu.Lock()
		defer w.mu.Unlock()
		renewAt = time.Now().Add(time.Until(w.leaseUntil) / 2)
	}
	return &data.RetryBy{Err: err, At: renewAt}
}

// wait returns when the lease is to be renewed (true), when a read may be
// due (false), or with the error of a cancelled ctx or a rejected push.
func (w *Watcher) wait(ctx context.Context, renewAt time.Time) (bool, error) {
	w.mu.Lock()
	resyncAt := w.resyncAt
	w.mu.Unlock()
	renew := time.NewTimer(time.Until(renewAt))
	defer renew.Stop()
	resync := time.NewTimer(time.Until(resyncAt))
	defer resync.Stop()
	select {
	case <-ctx.Done():
		return false, ctx.Err()
	case <-renew.C:
		return true, nil
	case <-resync.C:
		return false, nil
	case <-w.rejected:
		w.mu.Lock()
		defer w.mu.Unlock()
		return false, w.rejection // nil when a body was accepted since: only read again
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
		w.logVerified(p)
		return at, nil
	case <-timer.C:
		w.clearPending(p)
		// A confirmation committed under the lock before the deadline wins.
		select {
		case at := <-p.verified:
			w.logVerified(p)
			return at, nil
		default:
		}
		return time.Time{}, &data.AcquisitionError{Code: data.CodeSubscribeFailed, Message: "hub did not verify the subscription"}
	case <-ctx.Done():
		w.clearPending(p)
		return time.Time{}, ctx.Err()
	}
}

// logVerified records a new subscription; a renewal is routine.
func (w *Watcher) logVerified(p *pending) {
	level, msg := slog.LevelDebug, "websub renewed"
	if p.initial {
		level, msg = slog.LevelInfo, "websub subscribed"
	}
	w.cfg.Log.Log(p.ctx, level, msg, "topic", w.cfg.TopicURL)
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

// takeDueGet reports whether the topic is to be read now, and takes on
// everything that asked for it.
func (w *Watcher) takeDueGet() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	due := w.needGet || !time.Now().Before(w.resyncAt)
	w.needGet, w.rejection = false, nil
	return due
}

func (w *Watcher) setNeedGet() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.needGet = true
}

// noteRejection makes the topic be read again: by failing the Run in
// progress, so the core restarts it with backoff, or else in the next one.
func (w *Watcher) noteRejection(err error) {
	w.mu.Lock()
	w.needGet, w.rejection = true, err
	w.mu.Unlock()
	select {
	case w.rejected <- struct{}{}:
	default:
	}
}

// noteAccepted keeps an earlier rejection from failing the Run, which would
// report an error the source no longer has. The read it asked for stays due.
func (w *Watcher) noteAccepted() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.rejection = nil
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

// get reads the topic and submits it. Success starts the next Resync.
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
	if err := sink.Accept(data.Sample{Payload: body}); err != nil {
		return err
	}
	w.noteAccepted()
	w.mu.Lock()
	defer w.mu.Unlock()
	w.resyncAt = time.Now().Add(w.cfg.Resync)
	return nil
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
