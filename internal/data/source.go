package data

import (
	"context"
	"log/slog"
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

	// Contract and ContractVersion are the kind the source declares; every
	// sample must carry exactly these. Validator checks envelope and data.
	Contract        string
	ContractVersion int
	Validator       Validator

	// Mapper, when set, turns the producer's format into the envelope
	// before validation. nil means the producer speaks the kind natively.
	Mapper Mapper
}

// source is a spec plus its scheduling state, guarded by Service.mu.
type source struct {
	spec        SourceSpec
	log         *slog.Logger // carries the source id
	nextRefresh time.Time    // zero means due now
	failures    int
	requestID   uint64 // 0 means no request in flight

	watchCancel context.CancelFunc // non-nil while the watcher runs
	watchRun    uint64
	watchNext   time.Time // earliest restart after a failure
}
