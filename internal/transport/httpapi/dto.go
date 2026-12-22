package httpapi

import (
	"encoding/json"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

// Wire types for the browser protocol (architecture §4). Times are UTC.

type snapshotDTO struct {
	Revision   uint64               `json:"revision"`
	ServerTime time.Time            `json:"server_time"`
	BuildID    string               `json:"build_id"`
	Heartbeat  int                  `json:"heartbeat"` // seconds
	Config     any                  `json:"config"`    // public configuration, built by config
	Sources    map[string]sourceDTO `json:"sources"`
}

type updateDTO struct {
	Revision   uint64               `json:"revision"`
	ServerTime time.Time            `json:"server_time"`
	Sources    map[string]sourceDTO `json:"sources"`
}

type heartbeatDTO struct {
	ServerTime time.Time `json:"server_time"`
}

type sourceDTO struct {
	Sample *sampleDTO `json:"sample"`
	Error  *errorDTO  `json:"error"`
}

type sampleDTO struct {
	Data       json.RawMessage `json:"data"`
	ObservedAt *time.Time      `json:"observed_at,omitempty"`
	ReceivedAt time.Time       `json:"received_at"`
	ExpiresAt  *time.Time      `json:"expires_at,omitempty"`
}

type errorDTO struct {
	Code    string    `json:"code"`
	Message string    `json:"message"`
	At      time.Time `json:"at"`
}

func sourcesDTO(states map[string]data.SourceState) map[string]sourceDTO {
	out := make(map[string]sourceDTO, len(states))
	for id, st := range states {
		out[id] = toSourceDTO(st)
	}
	return out
}

func toSourceDTO(st data.SourceState) sourceDTO {
	var out sourceDTO
	if c := st.Current; c != nil {
		out.Sample = &sampleDTO{
			Data:       c.Data,
			ObservedAt: utcPtr(c.ObservedAt),
			ReceivedAt: c.ReceivedAt.UTC(),
			ExpiresAt:  utcPtr(c.ExpiresAt),
		}
	}
	out.Error = toErrorDTO(st.LastError)
	return out
}

func toErrorDTO(e *data.AcquisitionError) *errorDTO {
	if e == nil {
		return nil
	}
	return &errorDTO{Code: e.Code, Message: e.Message, At: e.At.UTC()}
}

func utcPtr(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	u := t.UTC()
	return &u
}
