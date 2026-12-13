// Package data is the application core: summary state, subscriptions and,
// later, acceptance and scheduling. It imports only the standard library.
package data

import (
	"encoding/json"
	"time"
)

// Sample is one complete piece of data from an acquisition adapter.
type Sample struct {
	Payload    json.RawMessage
	Version    string     // optional external monotonic version
	ObservedAt *time.Time // optional
}

// CachedSample is an accepted sample. Immutable after construction.
type CachedSample struct {
	Sample
	ReceivedAt time.Time
	ExpiresAt  *time.Time // nil means never expires
}

// AcquisitionError is the public error of a source.
type AcquisitionError struct {
	Code    string
	Message string
	At      time.Time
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
