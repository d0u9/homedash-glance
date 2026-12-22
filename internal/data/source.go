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
// composition root builds it from configuration. Exactly one of Fetcher,
// Watcher and Inputs is set; Interval and Timeout apply to Fetcher only.
type SourceSpec struct {
	ID      string
	Fetcher Fetcher
	Watcher Watcher
	// Inputs are watchers by name whose payloads are combined into one
	// document (contracts/topics) once each has submitted one. They need a
	// Mapper, because that document is not an envelope.
	Inputs   map[string]Watcher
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

// source is one configured source: its spec and what acquires its data.
type source struct {
	spec   SourceSpec
	log    *slog.Logger // names the source
	inputs []*input     // in name order; fixed
	comb   *combination // joins the inputs of a spec with Inputs; else nil

	// accepts counts the bodies accepted from several inputs. It is written
	// under both Service.mu and comb.mu, so either one is enough to read it.
	accepts uint64
}

// failing is the first input whose latest acquisition failed, or nil. Its
// error is the one browsers see, so an input that recovers never hides
// another that still fails. The caller holds Service.mu.
func (src *source) failing() *input {
	for _, in := range src.inputs {
		if in.err != nil {
			return in
		}
	}
	return nil
}

// publicError is the source's error for browsers. The caller holds
// Service.mu.
func (src *source) publicError() *AcquisitionError {
	if in := src.failing(); in != nil {
		return in.err
	}
	return nil
}

// input is one acquisition of a source's data and its scheduling state,
// guarded by Service.mu.
type input struct {
	src     *source
	name    string       // its key in the combined document; empty for an only input
	log     *slog.Logger // names the source, and the input when it has a name
	watcher Watcher      // nil: the source's Fetcher is due at nextRefresh

	failures int               // consecutive
	err      *AcquisitionError // of the latest acquisition; nil after a success

	nextRefresh time.Time // zero means due now
	requestID   uint64    // 0 means no request in flight

	watchCancel context.CancelFunc // non-nil while the watcher runs
	watchRun    uint64
	watchNext   time.Time // earliest restart after a failure
	earlyRuns   int       // before watchNext, since a body was last taken
}

// maxEarlyRuns is how many runs before their time an input gets until a body
// of its own is taken. After that the body is just bad, and a busy neighbour
// must not defeat the backoff.
const maxEarlyRuns = 2

// overtaken reports whether the latest failure is of a combined document and
// another input's body has been accepted since, so that a retry may succeed
// before its time. The caller holds Service.mu.
func (in *input) overtaken() bool {
	return in.err != nil && in.earlyRuns < maxEarlyRuns && in.err.joined != 0 && in.err.joined != in.src.accepts+1
}

// succeeded forgets the failures: the latest acquisition worked. The caller
// holds Service.mu.
func (in *input) succeeded() {
	in.failures, in.err, in.earlyRuns = 0, nil, 0
}

// named puts the input's name, if it has one, in front of a public error's
// message.
func (in *input) named(aerr *AcquisitionError) *AcquisitionError {
	if in.name == "" {
		return aerr
	}
	out := *aerr
	out.Message = in.name + ": " + out.Message
	return &out
}
