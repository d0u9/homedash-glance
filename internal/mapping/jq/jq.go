// Package jq implements the core's Mapper with gojq: a source's jq program
// turns a producer's own format into a homedash envelope.
package jq

import (
	"bytes"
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
//
// ponytail: memory is not bounded. One expression such as "x" * 1e9
// allocates before the time limit can act, and gojq has no allocation
// hook. Mappings are deployment code the operator trusts, like the
// configuration; bound it by running mappings in a child process with a
// memory limit if untrusted mappings ever need to run.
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

// runError is a failure of the program on its input. Error is safe to log;
// err is gojq's own, which can quote the input.
type runError struct{ err error }

func (e *runError) Error() string {
	return fmt.Sprintf("the program failed on its input (%T)", e.err)
}

// Detailed returns gojq's own error when err is a failed run, for a
// caller whose input is its user's own. Never log the result.
func Detailed(err error) error {
	if re, ok := errors.AsType[*runError](err); ok {
		return re.err
	}
	return err
}

// Map runs the program on doc. It must produce exactly one value. Its errors
// never quote doc.
func (m *Mapping) Map(doc []byte) ([]byte, error) {
	// UseNumber keeps integers beyond 2^53 exact; gojq accepts json.Number.
	dec := json.NewDecoder(bytes.NewReader(doc))
	dec.UseNumber()
	var in any
	if err := dec.Decode(&in); err != nil {
		return nil, &runError{err}
	}
	ctx, cancel := context.WithTimeout(context.Background(), Timeout)
	defer cancel()
	iter := m.code.RunWithContext(ctx, in)
	out, err := next(iter)
	if err != nil {
		return nil, err
	}
	if v, more := iter.Next(); more {
		if err, ok := v.(error); ok {
			return nil, failed(err)
		}
		return nil, errors.New("mapping produced more than one value")
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, &runError{err}
	}
	return b, nil
}

func next(iter gojq.Iter) (any, error) {
	v, ok := iter.Next()
	if !ok {
		return nil, errors.New("mapping produced no value")
	}
	if err, isErr := v.(error); isErr {
		return nil, failed(err)
	}
	return v, nil
}

func failed(err error) error {
	if errors.Is(err, context.DeadlineExceeded) {
		return fmt.Errorf("mapping ran longer than %s", Timeout)
	}
	return &runError{err}
}
