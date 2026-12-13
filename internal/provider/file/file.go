// Package file reads a source from a file, such as a layout an editor
// exported. The file holds a kind's data; Fetch wraps it in the envelope.
package file

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"strconv"

	"github.com/d0u9/homedash-glance/internal/data"
)

// Fetcher reads one file.
type Fetcher struct {
	path            string
	contract        string
	contractVersion int
}

// New returns a fetcher for path, whose content is data of the given kind.
func New(path, contract string, contractVersion int) *Fetcher {
	return &Fetcher{path: path, contract: contract, contractVersion: contractVersion}
}

// envelope is contracts/envelope. A file promises nothing about time:
// observed_at and max_silence_seconds are null.
type envelope struct {
	Contract          string          `json:"contract"`
	ContractVersion   int             `json:"contract_version"`
	DataVersion       string          `json:"data_version"`
	ObservedAt        *string         `json:"observed_at"`
	MaxSilenceSeconds *int64          `json:"max_silence_seconds"`
	Data              json.RawMessage `json:"data"`
}

// Fetch implements data.Fetcher. data_version is the file's modification
// time in nanoseconds, so saving the file again publishes it.
// ponytail: an edit within the file system's mtime resolution is missed
// until the next one; hash the content if that matters.
func (f *Fetcher) Fetch(context.Context) (data.Sample, error) {
	fh, err := os.Open(f.path)
	if err != nil {
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeUnreachable, Message: "the file cannot be opened"}
	}
	defer fh.Close()
	info, err := fh.Stat()
	if err != nil {
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeUnreachable, Message: "the file cannot be read"}
	}
	body, err := io.ReadAll(io.LimitReader(fh, data.MaxEntryBytes+1))
	if err != nil {
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeUnreachable, Message: "the file cannot be read"}
	}
	if len(body) > data.MaxEntryBytes {
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeTooLarge, Message: "the file exceeds the size limit"}
	}
	if !json.Valid(body) {
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeInvalidJSON, Message: "the file is not valid JSON"}
	}
	out, err := json.Marshal(envelope{
		Contract: f.contract, ContractVersion: f.contractVersion,
		DataVersion: strconv.FormatInt(info.ModTime().UnixNano(), 10), Data: body,
	})
	return data.Sample{Payload: out}, err
}
