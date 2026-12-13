// Package jq implements the core's Mapper with gojq: a source's jq program
// turns a producer's own format into a homedash envelope.
package jq

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/itchyny/gojq"
)

// Timeout bounds one run of a mapping.
const Timeout = time.Second

// Mapping is one compiled jq program. It is sandboxed: gojq gives it no
// environment variables, no input or inputs and no file or network
// access, and every run is cut off after Timeout.
type Mapping struct {
	code *gojq.Code
}

// Compile parses and compiles src. name appears in errors.
func Compile(name, src string) (*Mapping, error) {
	q, err := gojq.Parse(src)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	code, err := gojq.Compile(q, gojq.WithEnvironLoader(func() []string { return nil }))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	return &Mapping{code: code}, nil
}

// Map runs the program on doc. It must produce exactly one value.
func (m *Mapping) Map(doc []byte) ([]byte, error) {
	var in any
	if err := json.Unmarshal(doc, &in); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), Timeout)
	defer cancel()
	iter := m.code.RunWithContext(ctx, in)
	out, err := next(iter)
	if err != nil {
		return nil, err
	}
	if _, more := iter.Next(); more {
		return nil, errors.New("mapping produced more than one value")
	}
	return json.Marshal(out)
}

func next(iter gojq.Iter) (any, error) {
	v, ok := iter.Next()
	if !ok {
		return nil, errors.New("mapping produced no value")
	}
	if err, isErr := v.(error); isErr {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, fmt.Errorf("mapping ran longer than %s", Timeout)
		}
		return nil, err
	}
	return v, nil
}
