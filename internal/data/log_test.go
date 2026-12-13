package data

import (
	"bytes"
	"context"
	"log/slog"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// logLines is a logger without times and the lines it wrote.
func logLines() (*slog.Logger, func() []string) {
	var out bytes.Buffer
	log := slog.New(slog.NewTextHandler(&out, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	}))
	return log, func() []string {
		text := strings.TrimSpace(out.String())
		out.Reset()
		if text == "" {
			return nil
		}
		return strings.Split(text, "\n")
	}
}

// TestLogsChangesOnly: a source is logged when it starts to fail, fails in
// another way and recovers, not on every retry; so is each change of the
// number of clients.
func TestLogsChangesOnly(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		log, lines := logLines()
		f := &fakeFetcher{payload: "{}"}
		spec := testSource().spec
		spec.Fetcher, spec.Interval, spec.Timeout = f, time.Minute, time.Second
		svc := NewService([]SourceSpec{spec}, log)
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		go svc.Run(ctx)
		expect := func(after string, want ...string) {
			t.Helper()
			time.Sleep(time.Hour)
			synctest.Wait()
			if got := lines(); strings.Join(got, "\n") != strings.Join(want, "\n") {
				t.Errorf("%s: got %q, want %q", after, got, want)
			}
		}
		sub, _, _ := svc.Subscribe()
		expect("a client and good data", `level=INFO msg="clients changed" clients=1`)
		f.set("", &AcquisitionError{Code: CodeHTTPStatus, Message: "status 500"})
		expect("an hour of failures", `level=WARN msg="source failing" source=s err="http_status: status 500"`)
		f.set("", &AcquisitionError{Code: CodeTimeout, Message: "request timed out"})
		expect("another failure", `level=WARN msg="source failing" source=s err="timeout: request timed out"`)
		f.set("{}", nil)
		expect("good data", `level=INFO msg="source recovered" source=s`)
		sub.Cancel()
		sub.Cancel()
		expect("the client left", `level=INFO msg="clients changed" clients=0`)
	})
}
