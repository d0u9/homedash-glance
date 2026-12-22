package httpapi

import (
	"bytes"
	"errors"
	"log/slog"
	"net"
	"strings"
	"testing"
)

// TestDeliveredOmitsTheClient: a failed write is logged without the
// address of the browser that went away.
func TestDeliveredOmitsTheClient(t *testing.T) {
	var out bytes.Buffer
	a := &api{opts: Options{Log: slog.New(slog.NewTextHandler(&out, &slog.HandlerOptions{Level: slog.LevelDebug}))}}
	a.delivered(nil)
	if out.Len() != 0 {
		t.Fatalf("a delivered response is logged: %s", out.String())
	}
	a.delivered(&net.OpError{Op: "write", Net: "tcp", Addr: &net.TCPAddr{IP: net.IPv4(192, 0, 2, 7), Port: 9}, Err: errors.New("broken pipe")})
	if got := out.String(); !strings.Contains(got, "broken pipe") || strings.Contains(got, "192.0.2.7") {
		t.Fatalf("log %q", got)
	}
}
