package data

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"fmt"
	"math"
	"time"
)

// EnvelopeContract is the contract every sample arrives in
// (contracts/envelope).
const EnvelopeContract = "homedash.envelope"

// Validator checks a document against a contract this build implements.
// The core defines it; an adapter implements it and the app injects it.
// The error is logged, so it never quotes a value of the document.
type Validator interface {
	Validate(contract string, doc []byte) error
}

// Mapper turns one payload in a producer's own format into an envelope.
// Implementations bound their own run time and sandbox the program. The
// error is logged, so it never quotes doc.
type Mapper interface {
	Map(doc []byte) ([]byte, error)
}

// Envelope is contracts/envelope. An adapter whose source has none, such as
// a file, builds one.
type Envelope struct {
	Contract          string         `json:"contract"`
	ContractVersion   int            `json:"contract_version"`
	DataVersion       string         `json:"data_version"`
	ObservedAt        *time.Time     `json:"observed_at"`
	MaxSilenceSeconds *int64         `json:"max_silence_seconds"`
	Data              jsontext.Value `json:"data"`
}

// openEnvelope checks raw against the envelope contract, then the source's
// declared kind and version, then data against that kind.
func (src *source) openEnvelope(raw []byte, now time.Time) (Envelope, *AcquisitionError) {
	spec := src.spec
	if err := spec.Validator.Validate(EnvelopeContract, raw); err != nil {
		return Envelope{}, invalidDocument(now, EnvelopeContract, err)
	}
	var env Envelope
	if err := json.Unmarshal(raw, &env); err != nil {
		return Envelope{}, invalidDocument(now, EnvelopeContract, decodeError(err))
	}
	if env.Contract != spec.Contract || env.ContractVersion != spec.ContractVersion {
		producer := env.Contract
		if producer != spec.Contract {
			producer = "a different contract"
		}
		cause := fmt.Errorf("the producer sends %s version %d, not %s version %d",
			env.Contract, env.ContractVersion, spec.Contract, spec.ContractVersion)
		return Envelope{}, &AcquisitionError{Code: CodeContractMismatch, At: now, cause: cause, Message: fmt.Sprintf(
			"the producer sends %s version %d; this source expects %s version %d. "+
				"Update the producer, change the source's contract, or bridge the old format with a mapping",
			producer, env.ContractVersion, spec.Contract, spec.ContractVersion)}
	}
	if err := spec.Validator.Validate(spec.Contract, env.Data); err != nil {
		return Envelope{}, invalidDocument(now, spec.Contract, err)
	}
	return env, nil
}

// expiresAt is observed_at plus max_silence_seconds, as the producer
// promises. Without observed_at it counts from receipt; without a promise
// the data never expires.
func (env Envelope) expiresAt(received time.Time) (*time.Time, *AcquisitionError) {
	if env.MaxSilenceSeconds == nil {
		return nil, nil
	}
	if *env.MaxSilenceSeconds > math.MaxInt64/int64(time.Second) {
		return nil, rejected(received, "max_silence_seconds exceeds the supported duration")
	}
	base := received
	if env.ObservedAt != nil {
		base = *env.ObservedAt
	}
	t := base.Add(time.Duration(*env.MaxSilenceSeconds) * time.Second)
	if _, err := t.UTC().MarshalJSON(); err != nil {
		return nil, rejected(received, "expiry is outside the RFC 3339 range")
	}
	return &t, nil
}

func rejected(now time.Time, format string, args ...any) *AcquisitionError {
	return &AcquisitionError{Code: CodeRejected, Message: fmt.Sprintf(format, args...), At: now}
}

// decodeError names where decoding failed; the library's error can quote the
// value there.
func decodeError(err error) error {
	if se, ok := errors.AsType[*json.SemanticError](err); ok {
		return fmt.Errorf("cannot decode the value at %q", se.JSONPointer)
	}
	return errors.New("cannot decode the document")
}

func invalidDocument(now time.Time, contract string, err error) *AcquisitionError {
	aerr := rejected(now, "invalid %s document; the server log has the details", contract)
	aerr.cause = fmt.Errorf("invalid %s document: %w", contract, err)
	return aerr
}
