package data

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"fmt"
	"log/slog"
	"math"
	"time"
)

// EnvelopeContract is the contract every sample arrives in
// (contracts/envelope).
const EnvelopeContract = "homedash.envelope"

// Validator checks a document against a contract this build implements.
// The core defines it; an adapter implements it and the app injects it.
// The error lists every violation and never includes the document.
type Validator interface {
	Validate(contract string, doc []byte) error
}

// Mapper turns one payload in a producer's own format into an envelope.
// Implementations bound their own run time and sandbox the program.
type Mapper interface {
	Map(doc []byte) ([]byte, error)
}

// envelope is the decoded form of contracts/envelope.
type envelope struct {
	Contract          string         `json:"contract"`
	ContractVersion   int            `json:"contract_version"`
	DataVersion       string         `json:"data_version"`
	ObservedAt        *time.Time     `json:"observed_at"`
	MaxSilenceSeconds *int64         `json:"max_silence_seconds"`
	Data              jsontext.Value `json:"data"`
}

// openEnvelope checks raw against the envelope contract, then the source's
// declared kind and version, then data against that kind.
func (src *source) openEnvelope(raw []byte, now time.Time) (envelope, *AcquisitionError) {
	spec := src.spec
	if err := spec.Validator.Validate(EnvelopeContract, raw); err != nil {
		return envelope{}, src.invalidDocument(now, EnvelopeContract, err)
	}
	var env envelope
	if err := json.Unmarshal(raw, &env); err != nil {
		return envelope{}, src.invalidDocument(now, EnvelopeContract, err)
	}
	if env.Contract != spec.Contract || env.ContractVersion != spec.ContractVersion {
		producer := env.Contract
		if producer != spec.Contract {
			slog.Warn("unexpected contract", "source", spec.ID, "contract", producer)
			producer = "a different contract"
		}
		return envelope{}, &AcquisitionError{Code: CodeContractMismatch, At: now, Message: fmt.Sprintf(
			"the producer sends %s version %d; this source expects %s version %d. "+
				"Update the producer, change the source's contract, or bridge the old format with a mapping",
			producer, env.ContractVersion, spec.Contract, spec.ContractVersion)}
	}
	if err := spec.Validator.Validate(spec.Contract, env.Data); err != nil {
		return envelope{}, src.invalidDocument(now, spec.Contract, err)
	}
	return env, nil
}

// expiresAt is observed_at plus max_silence_seconds, as the producer
// promises. Without observed_at it counts from receipt; without a promise
// the data never expires.
func (env envelope) expiresAt(received time.Time) (*time.Time, *AcquisitionError) {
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

func (src *source) invalidDocument(now time.Time, contract string, err error) *AcquisitionError {
	slog.Warn("contract validation failed", "source", src.spec.ID, "contract", contract, "err", err)
	return rejected(now, "invalid %s document; the server log has the details", contract)
}
