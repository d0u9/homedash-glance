// Package data is the application core: summary state, subscriptions and,
// later, acceptance and scheduling. It imports only the standard library.
package data

import (
	"encoding/json"
	"time"
)

// Sample is one complete body from an acquisition adapter, not yet checked:
// an envelope (contracts/envelope), or the producer's own format when the
// source has a mapping.
type Sample struct {
	Payload json.RawMessage
}

// CachedSample is an accepted sample. Immutable after construction.
type CachedSample struct {
	Data        json.RawMessage // the kind's data
	DataVersion string
	ObservedAt  *time.Time // nil: the producer does not know
	ReceivedAt  time.Time
	ExpiresAt   *time.Time // nil means never expires
}

// AcquisitionError is the public error of a source.
type AcquisitionError struct {
	Code    string
	Message string
	At      time.Time

	cause  error  // what the log says instead of Message; never quotes the input
	joined uint64 // of a combined document: source.accepts+1 when it failed; else 0
}

// SourceState is the public state of one source.
type SourceState struct {
	Current   *CachedSample
	LastError *AcquisitionError
}

// Snapshot is the state at one revision. An update batch has the same
// shape and holds only the sources that changed.
type Snapshot struct {
	Revision uint64
	Sources  map[string]SourceState
}
