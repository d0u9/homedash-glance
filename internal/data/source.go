package data

import (
	"context"
	"time"
)

// Fetcher completes one pull and returns a full sample. A failure should
// be an *AcquisitionError so its code and filtered message reach clients.
type Fetcher interface {
	Fetch(ctx context.Context) (Sample, error)
}

// SourceSpec is everything the core needs to run one source. The
// composition root builds it from configuration. Exactly one of Fetcher
// and Watcher is set; Interval and Timeout apply to Fetcher only.
type SourceSpec struct {
	ID       string
	Fetcher  Fetcher
	Watcher  Watcher
	Interval time.Duration
	Timeout  time.Duration
	TTL      time.Duration // 0 means never expires
	Fields   Fields
}

// source is a spec plus its scheduling state, guarded by Service.mu.
type source struct {
	spec        SourceSpec
	nextRefresh time.Time // zero means due now
	failures    int
	requestID   uint64 // 0 means no request in flight

	watchCancel context.CancelFunc // non-nil while the watcher runs
	watchRun    uint64
	watchNext   time.Time // earliest restart after a failure
}
