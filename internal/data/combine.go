package data

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"maps"
	"slices"
	"sync"
	"time"
)

// newSource builds a source with one input for each of spec.Inputs, or with
// the one that spec's Watcher or Fetcher is.
func newSource(spec SourceSpec, log *slog.Logger) *source {
	src := &source{spec: spec, log: log.With("source", spec.ID)}
	if len(spec.Inputs) == 0 {
		src.inputs = []*input{{src: src, log: src.log, watcher: spec.Watcher}}
		return src
	}
	src.comb = &combination{payloads: make(map[string]json.RawMessage, len(spec.Inputs))}
	for _, name := range slices.Sorted(maps.Keys(spec.Inputs)) {
		src.inputs = append(src.inputs, &input{
			src: src, name: name, log: src.log.With("input", name), watcher: spec.Inputs[name],
		})
	}
	return src
}

// combination joins the inputs of one source: its mapping reads one
// document (contracts/topics) with the latest accepted payload of each.
type combination struct {
	// mu makes "swap one payload in, map, accept" one step, so concurrent
	// inputs never lose each other's payload. It is taken before Service.mu,
	// never after it, and only the accept path of this source waits for it.
	mu       sync.Mutex
	payloads map[string]json.RawMessage // by input name; guarded by mu
}

// accept runs the accept path for one input's payload. A rejected or older
// payload is not kept: it would make every later document fail or look old.
func (c *combination) accept(k sourceSink, sample Sample) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	cached, aerr := c.prepare(k.in, sample.Payload, time.Now())
	accepted, err := k.settle(cached, aerr)
	if accepted {
		c.payloads[k.in.name] = sample.Payload
	}
	return err
}

// prepare joins payload with the other inputs' and prepares the result. It
// returns no sample and no error while other inputs are still missing. The
// caller holds c.mu.
func (c *combination) prepare(in *input, payload []byte, now time.Time) (*CachedSample, *AcquisitionError) {
	if !json.Valid(payload) {
		return nil, invalidJSON(now)
	}
	parts := maps.Clone(c.payloads)
	parts[in.name] = payload
	var doc bytes.Buffer
	enc := json.NewEncoder(&doc)
	enc.SetEscapeHTML(false) // escapes would count towards the size limit
	if err := enc.Encode(parts); err != nil {
		return nil, invalidJSON(now)
	}
	var cached *CachedSample
	aerr := checkSize(doc.Bytes(), now)
	if aerr == nil && len(parts) == len(in.src.inputs) {
		cached, aerr = in.src.prepare(Sample{Payload: doc.Bytes()}, now)
	}
	if aerr != nil {
		// The cause may be any input, not only the one that just arrived.
		const combined = "combined with the other inputs: "
		aerr.Message = combined + aerr.Message
		if aerr.cause != nil {
			aerr.cause = fmt.Errorf(combined+"%w", aerr.cause)
		}
		aerr.joined = in.src.accepts + 1
	}
	return cached, aerr
}
