package websub

import (
	"bytes"
	"encoding/json"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

// envelope is the shape n8n uses for both topic responses and pushes
// (architecture §5.1).
type envelope struct {
	Version    json.RawMessage `json:"version"`
	ObservedAt string          `json:"observed_at"`
	Data       json.RawMessage `json:"data"`
}

// parseEnvelope turns a topic body into a sample. version may be a JSON
// string or number; an observed_at that is not RFC 3339 is dropped.
func parseEnvelope(body []byte) (data.Sample, error) {
	var env envelope
	if err := json.Unmarshal(body, &env); err != nil {
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeInvalidJSON, Message: "topic body is not valid JSON"}
	}
	if len(env.Data) == 0 {
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeRejected, Message: "topic body has no data"}
	}
	s := data.Sample{Payload: env.Data, Version: versionText(env.Version)}
	if t, err := time.Parse(time.RFC3339, env.ObservedAt); err == nil {
		s.ObservedAt = &t
	}
	return s, nil
}

func versionText(raw json.RawMessage) string {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || string(raw) == "null" {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s
	}
	return string(raw)
}
