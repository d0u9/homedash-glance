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

// sameFailure reports whether e adds nothing to the log after before: the
// code is the same, and so are the details when there are any.
func (e *AcquisitionError) sameFailure(before *AcquisitionError) bool {
	if before == nil || e.Code != before.Code {
		return false
	}
	return e.cause == nil && before.cause == nil || e.LogValue().Equal(before.LogValue())
}

// prepare runs the lock-free part of the accept path: size, JSON,
// mapping, contract validation, expiry. The accept rule runs under the lock.
func (src *source) prepare(sample Sample, now time.Time) (*CachedSample, *AcquisitionError) {
	if aerr := checkSize(sample.Payload, now); aerr != nil {
		return nil, aerr
	}
	if !json.Valid(sample.Payload) {
		return nil, invalidJSON(now)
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

func checkSize(payload []byte, now time.Time) *AcquisitionError {
	if len(payload) > MaxEntryBytes {
		return &AcquisitionError{Code: CodeTooLarge, Message: "payload exceeds the size limit", At: now}
	}
	return nil
}

func invalidJSON(now time.Time) *AcquisitionError {
	return &AcquisitionError{Code: CodeInvalidJSON, Message: "payload is not valid JSON", At: now}
}

// mapPayload runs the source's mapping, if any. Its output passes the
// same size and JSON checks as a native payload.
func (src *source) mapPayload(payload []byte, now time.Time) ([]byte, *AcquisitionError) {
	if src.spec.Mapper == nil {
		return payload, nil
	}
	out, err := src.spec.Mapper.Map(payload)
	if err != nil {
		// Mapper errors never quote the input. The detail still goes to the
		// log only; "homedash-glance map" shows the full message.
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
// the sample; an equal one confirms it; a smaller one is dropped. Each of
// the three clears the error, except an equal one received before the last. No sample and no error means an input arrived while others
// are still missing. The caller holds s.mu, and logs the returned change
// once it has released it. accepted is false for a failed or dropped sample.
func (s *Service) acceptLocked(in *input, cached *CachedSample, aerr *AcquisitionError) (change healthChange, accepted bool) {
	src := in.src
	id := src.spec.ID
	st := s.states[id]
	change = healthChange{before: in.err, after: aerr}
	if aerr != nil {
		in.err = in.named(aerr)
		in.failures++
		st.LastError = src.publicError()
		s.commitLocked(id, st)
		return change, false
	}
	if cur := st.Current; cur != nil {
		switch compareVersions(cached.DataVersion, cur.DataVersion) {
		case -1:
			// The body is dropped, but acquiring it worked.
			in.succeeded()
			if next := (SourceState{Current: cur, LastError: src.publicError()}); next != st {
				s.commitLocked(id, next)
			}
			return change, false
		case 0:
			// Concurrent pushes can finish validation in reverse receipt order.
			if cached.ReceivedAt.Before(cur.ReceivedAt) {
				return healthChange{}, false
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
	in.succeeded()
	if src.comb != nil {
		src.accepts++
		s.signalWake() // an input that waited for this one is due now
	}
	if next := (SourceState{Current: cached, LastError: src.publicError()}); next != st {
		s.commitLocked(id, next)
	}
	return change, true
}

// healthChange is one input's error before and after a commit.
type healthChange struct {
	before, after *AcquisitionError
}

// logTo records an input that starts to fail, fails in another way or
// recovers. A retry that fails the same way adds nothing. The caller does
// not hold s.mu.
func (c healthChange) logTo(log *slog.Logger) {
	switch {
	case c.after != nil && !c.after.sameFailure(c.before):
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
