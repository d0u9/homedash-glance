// Package file reads a source from a file, such as a layout an editor
// exported. The file holds a kind's data; Fetch wraps it in the envelope.
package file

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"os"
	"strconv"
	"sync"

	"github.com/d0u9/homedash-glance/internal/data"
)

// Fetcher reads one file. It remembers the last version it gave out, so
// versions only grow.
type Fetcher struct {
	path            string
	contract        string
	contractVersion int

	mu      sync.Mutex
	version int64    // last data_version given out
	sum     [32]byte // SHA-256 of that content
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
// time in nanoseconds, so saving the file again publishes it. Only a
// regular file is opened: a FIFO or device would block the read.
func (f *Fetcher) Fetch(ctx context.Context) (data.Sample, error) {
	if err := ctx.Err(); err != nil {
		return data.Sample{}, err
	}
	if st, err := os.Stat(f.path); err != nil || !st.Mode().IsRegular() {
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeUnreachable, Message: "the source must be a readable regular file"}
	}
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
		DataVersion: strconv.FormatInt(f.versionOf(info.ModTime().UnixNano(), body), 10), Data: body,
	})
	return data.Sample{Payload: out}, err
}

// versionOf is the file's modification time, unless that would not grow
// while the content changed: a file restored with its old time (rsync -a,
// cp -p, a backup) then gets the next version, so it is not discarded as
// older. Unchanged content keeps its version and only confirms.
func (f *Fetcher) versionOf(mtime int64, body []byte) int64 {
	sum := sha256.Sum256(body)
	f.mu.Lock()
	defer f.mu.Unlock()
	switch {
	case sum == f.sum && f.version != 0:
	case mtime > f.version:
		f.version = mtime
	default:
		f.version++
	}
	f.sum = sum
	return f.version
}
