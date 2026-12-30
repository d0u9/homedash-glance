package config

import (
	"strings"
	"testing"
)

func TestDetails(t *testing.T) {
	const markets = "sources:\n  markets: {contract: homedash.quote, pull: {connection: producer, path: /quotes, interval: 1m}}\n"
	cases := []struct{ name, body, wantErr string }{
		{"valid", "details:\n  bars: {contract: homedash.bars, connection: producer, path: '/bars/{key}?days=3500'}\n", ""},
		{"mapping without a directory", "details:\n  bars: {contract: homedash.bars, connection: producer, mapping: bars.jq, path: '/{key}'}\n", "details.bars.mapping: needs mappings_dir"},
		{"mapping outside the directory", "details:\n  bars: {contract: homedash.bars, connection: producer, mapping: ../bars.jq, path: '/{key}'}\n", "details.bars.mapping: must be a file name"},
		{"no key", "details:\n  bars: {contract: homedash.bars, connection: producer, path: /bars}\n", "holding {key} once"},
		{"two keys", "details:\n  bars: {contract: homedash.bars, connection: producer, path: '/{key}/{key}'}\n", "holding {key} once"},
		{"unknown connection", "details:\n  bars: {contract: homedash.bars, connection: nope, path: '/{key}'}\n", `unknown connection "nope"`},
		{"bad name", "details:\n  Bars: {contract: homedash.bars, connection: producer, path: '/{key}'}\n", "name must match"},
		{"two of one contract", "details:\n  a: {contract: homedash.bars, connection: producer, path: '/{key}'}\n  b: {contract: homedash.bars, connection: producer, path: '/{key}'}\n", "details.a already serves homedash.bars"},
		{"two of one contract, one for a source", markets + "details:\n  a: {contract: homedash.bars, connection: producer, path: '/{key}'}\n  b: {contract: homedash.bars, source: markets, connection: producer, path: '/{key}'}\n", ""},
		{"two for one source", markets + "details:\n  a: {contract: homedash.bars, source: markets, connection: producer, path: '/{key}'}\n  b: {contract: homedash.bars, source: markets, connection: producer, path: '/{key}'}\n", "details.a already serves homedash.bars"},
		{"unknown source", "details:\n  bars: {contract: homedash.bars, source: nope, connection: producer, path: '/{key}'}\n", `unknown source "nope"`},
		{"unknown field", "details:\n  bars: {contract: homedash.bars, connection: producer, path: '/{key}', ttl: 1h}\n", "field ttl not found"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := Load(writeFile(t, base+tc.body))
			switch {
			case tc.wantErr == "" && err != nil:
				t.Fatalf("unexpected error: %v", err)
			case tc.wantErr != "" && (err == nil || !strings.Contains(err.Error(), tc.wantErr)):
				t.Fatalf("error = %v, want %q", err, tc.wantErr)
			}
		})
	}
}
