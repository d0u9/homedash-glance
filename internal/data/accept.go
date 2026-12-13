package data

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"time"
)

// MaxEntryBytes caps one payload. Adapters stop reading past it.
// ponytail: fixed 4 MiB; becomes server.memory.max_entry_mib when the
// memory block is configured.
const MaxEntryBytes = 4 << 20

// Error codes of the browser protocol (architecture §4.3).
const (
	CodeTimeout          = "timeout"
	CodeUnreachable      = "unreachable"
	CodeHTTPStatus       = "http_status"
	CodeInvalidJSON      = "invalid_json"
	CodeTooLarge         = "too_large"
	CodeRejected         = "rejected"
	CodeSubscribeFailed  = "subscribe_failed"
	CodeContractMismatch = "contract_mismatch"
	CodeMappingFailed    = "mapping_failed"
)

func (e *AcquisitionError) Error() string { return e.Code + ": " + e.Message }

// LogValue is the error with the details browsers do not get.
func (e *AcquisitionError) LogValue() slog.Value {
	if e.cause == nil {
		return slog.StringValue(e.Error())
	}
	return slog.StringValue(e.Code + ": " + e.cause.Error())
}

// prepare runs the lock-free part of the accept path: size, JSON,
// mapping, contract validation, expiry. The accept rule runs under the lock.
func (src *source) prepare(sample Sample, now time.Time) (*CachedSample, *AcquisitionError) {
	if len(sample.Payload) > MaxEntryBytes {
		return nil, &AcquisitionError{Code: CodeTooLarge, Message: "payload exceeds the size limit", At: now}
	}
	if !json.Valid(sample.Payload) {
		return nil, &AcquisitionError{Code: CodeInvalidJSON, Message: "payload is not valid JSON", At: now}
	}
	payload, aerr := src.mapPayload(sample.Payload, now)
	if aerr != nil {
		return nil, aerr
	}
	env, aerr := src.openEnvelope(payload, now)
	if aerr != nil {
		return nil, aerr
	}
	expires, aerr := env.expiresAt(now)
	if aerr != nil {
		return nil, aerr
	}
	return &CachedSample{
		Data:        env.Data,
		DataVersion: env.DataVersion,
		ObservedAt:  env.ObservedAt,
		ReceivedAt:  now,
		ExpiresAt:   expires,
	}, nil
}

// mapPayload runs the source's mapping, if any. Its output passes the
// same size and JSON checks as a native payload.
func (src *source) mapPayload(payload []byte, now time.Time) ([]byte, *AcquisitionError) {
	if src.spec.Mapper == nil {
		return payload, nil
	}
	out, err := src.spec.Mapper.Map(payload)
	if err != nil {
		// Mapper errors never quote the input; browsers get none of the detail.
		return nil, &AcquisitionError{Code: CodeMappingFailed, Message: "the mapping failed; the server log has the details", At: now, cause: err}
	}
	if len(out) > MaxEntryBytes {
		return nil, &AcquisitionError{Code: CodeTooLarge, Message: "mapping output exceeds the size limit", At: now}
	}
	if !json.Valid(out) {
		return nil, &AcquisitionError{Code: CodeMappingFailed, Message: "mapping output is not valid JSON", At: now}
	}
	return out, nil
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
// and watchers alike, and owns the accept rule. A failure keeps the
// current data and sets the public error. A larger data_version replaces
// the sample; an equal one confirms it, clearing the error; a smaller one
// is dropped. The caller holds s.mu, and logs the returned change once it
// has released it.
func (s *Service) acceptLocked(src *source, cached *CachedSample, aerr *AcquisitionError) healthChange {
	id := src.spec.ID
	st := s.states[id]
	change := healthChange{before: st.LastError, after: aerr}
	if aerr != nil {
		st.LastError = aerr
		src.failures++
		s.commitLocked(id, st)
		return change
	}
	if cur := st.Current; cur != nil {
		switch compareVersions(cached.DataVersion, cur.DataVersion) {
		case -1:
			return healthChange{}
		case 0:
			// Concurrent pushes can finish validation in reverse receipt order.
			if cached.ReceivedAt.Before(cur.ReceivedAt) {
				return healthChange{}
			}
			if cached.ReceivedAt.Equal(cur.ReceivedAt) && sameInstant(cached.ObservedAt, cur.ObservedAt) &&
				sameInstant(cached.ExpiresAt, cur.ExpiresAt) {
				cached = cur
			} else {
				confirmed := *cached
				confirmed.Data, confirmed.DataVersion = cur.Data, cur.DataVersion
				cached = &confirmed
			}
		}
	}
	src.failures = 0
	if st.Current == cached && st.LastError == nil {
		return change
	}
	s.commitLocked(id, SourceState{Current: cached})
	return change
}

// healthChange is a source's public error before and after a commit.
type healthChange struct {
	before, after *AcquisitionError
}

// logTo records a source that starts to fail, fails in another way or
// recovers. A retry that fails the same way adds nothing. The caller does
// not hold s.mu.
func (c healthChange) logTo(log *slog.Logger) {
	switch {
	case c.after != nil && (c.before == nil || c.before.Code != c.after.Code):
		log.Warn("source failing", "err", c.after)
	case c.after == nil && c.before != nil:
		log.Info("source recovered")
	}
}

func sameInstant(a, b *time.Time) bool {
	return a == b || (a != nil && b != nil && a.Equal(*b))
}

// compareVersions orders data versions like cmp.Compare. Digit strings
// compare as numbers; others compare as strings (RFC 3339 UTC times sort
// that way).
func compareVersions(a, b string) int {
	if isDigits(a) && isDigits(b) {
		a, b = strings.TrimLeft(a, "0"), strings.TrimLeft(b, "0")
		if c := cmp.Compare(len(a), len(b)); c != 0 {
			return c
		}
	}
	return strings.Compare(a, b)
}

func isDigits(s string) bool {
	return s != "" && strings.Trim(s, "0123456789") == ""
}
