package data

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

// MaxEntryBytes caps one payload. Adapters stop reading past it.
// ponytail: fixed 4 MiB; becomes server.memory.max_entry_mib when the
// memory block is configured.
const MaxEntryBytes = 4 << 20

// Error codes of the browser protocol (architecture §4.3).
const (
	CodeTimeout         = "timeout"
	CodeUnreachable     = "unreachable"
	CodeHTTPStatus      = "http_status"
	CodeInvalidJSON     = "invalid_json"
	CodeTooLarge        = "too_large"
	CodeRejected        = "rejected"
	CodeSubscribeFailed = "subscribe_failed"
)

func (e *AcquisitionError) Error() string { return e.Code + ": " + e.Message }

// prepare runs the lock-free part of the accept path: size, JSON, fields,
// expiry. Version and request checks happen under the lock in finish.
func (src *source) prepare(sample Sample, now time.Time) (*CachedSample, *AcquisitionError) {
	if len(sample.Payload) > MaxEntryBytes {
		return nil, &AcquisitionError{Code: CodeTooLarge, Message: "payload exceeds the size limit", At: now}
	}
	if !json.Valid(sample.Payload) {
		return nil, &AcquisitionError{Code: CodeInvalidJSON, Message: "payload is not valid JSON", At: now}
	}
	adapted, err := src.spec.Fields.adapt(sample.Payload)
	if err != nil {
		return nil, &AcquisitionError{Code: CodeRejected, Message: "fields could not be applied", At: now}
	}
	base := now
	if sample.ObservedAt != nil {
		base = *sample.ObservedAt
	}
	var expires *time.Time
	if ttl := src.spec.TTL; ttl > 0 {
		t := base.Add(ttl)
		expires = &t
	}
	return &CachedSample{
		Sample:     Sample{Payload: adapted, Version: sample.Version, ObservedAt: sample.ObservedAt},
		ReceivedAt: now,
		ExpiresAt:  expires,
	}, nil
}

// toAcquisitionError keeps an adapter's coded error and maps the rest.
func toAcquisitionError(err error, now time.Time) *AcquisitionError {
	var ae *AcquisitionError
	if errors.As(err, &ae) {
		out := *ae
		out.At = now
		return &out
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return &AcquisitionError{Code: CodeTimeout, Message: "request timed out", At: now}
	}
	return &AcquisitionError{Code: CodeUnreachable, Message: "request failed", At: now}
}

// acceptLocked is the single commit point of the accept path, for pulls
// and watchers alike. A failure keeps the current data and sets the
// public error; a sample not newer than the current version is dropped.
// The caller holds s.mu.
func (s *Service) acceptLocked(src *source, cached *CachedSample, aerr *AcquisitionError) {
	id := src.spec.ID
	st := s.states[id]
	if aerr != nil {
		st.LastError = aerr
		src.failures++
		s.commitLocked(id, st)
		return
	}
	if cur := st.Current; cur != nil && !versionNewer(cached.Version, cur.Version) {
		return
	}
	src.failures = 0
	s.commitLocked(id, SourceState{Current: cached})
}
