package data

import "time"

// SourceStatus is one source as an operator sees it: the declared kind,
// the current state and how acquisition is going. Expiry is computed by
// Expired, never stored.
type SourceStatus struct {
	Contract        string
	ContractVersion int
	State           SourceState
	Failures        int // consecutive ones of the input State.LastError is from
	// Inputs is how each of several inputs is going, by name; nil for a source
	// with one, which State and Failures describe.
	Inputs map[string]InputStatus
}

// InputStatus is one of several inputs of a source.
type InputStatus struct {
	LastError *AcquisitionError
	Failures  int // consecutive failed acquisitions
}

// Expired reports whether the current sample has passed its promised
// expiry at now. No sample, or no promise, is not expired.
func (st SourceStatus) Expired(now time.Time) bool {
	c := st.State.Current
	return c != nil && c.ExpiresAt != nil && !now.Before(*c.ExpiresAt)
}

// Status is the whole service for operators. Reading it subscribes to
// nothing and does not make sources active.
type Status struct {
	Clients int
	Active  bool
	Sources map[string]SourceStatus
}

// Status returns the current status of every source.
func (s *Service) Status() Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := Status{
		Clients: len(s.subs),
		Active:  s.activeLocked(),
		Sources: make(map[string]SourceStatus, len(s.sources)),
	}
	for id, src := range s.sources {
		st := SourceStatus{
			Contract:        src.spec.Contract,
			ContractVersion: src.spec.ContractVersion,
			State:           s.states[id],
			Inputs:          src.inputStatus(),
		}
		if in := src.failing(); in != nil {
			st.Failures = in.failures
		}
		out.Sources[id] = st
	}
	return out
}

// inputStatus is the status of each of several inputs. The caller holds
// Service.mu.
func (src *source) inputStatus() map[string]InputStatus {
	if src.comb == nil {
		return nil
	}
	out := make(map[string]InputStatus, len(src.inputs))
	for _, in := range src.inputs {
		out[in.name] = InputStatus{LastError: in.err, Failures: in.failures}
	}
	return out
}

// activeLocked is the one rule for activity: active = clients > 0, with no
// grace period. The caller holds s.mu.
func (s *Service) activeLocked() bool { return len(s.subs) > 0 }
