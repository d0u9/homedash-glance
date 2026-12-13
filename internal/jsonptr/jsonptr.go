// Package jsonptr implements RFC 6901 JSON Pointer over values decoded by
// encoding/json. Go and TypeScript share its test vectors (architecture §12).
package jsonptr

import (
	"fmt"
	"strconv"
	"strings"
)

// Pointer is a parsed JSON Pointer. The empty pointer refers to the whole
// document.
type Pointer struct {
	tokens []string
}

// Parse checks the syntax of s and returns the pointer.
func Parse(s string) (Pointer, error) {
	if s == "" {
		return Pointer{}, nil
	}
	if !strings.HasPrefix(s, "/") {
		return Pointer{}, fmt.Errorf("json pointer %q: must be empty or start with /", s)
	}
	parts := strings.Split(s[1:], "/")
	for i, p := range parts {
		for j := 0; j < len(p); j++ {
			if p[j] == '~' && (j+1 == len(p) || (p[j+1] != '0' && p[j+1] != '1')) {
				return Pointer{}, fmt.Errorf("json pointer %q: bad escape", s)
			}
		}
		parts[i] = strings.NewReplacer("~1", "/", "~0", "~").Replace(p)
	}
	return Pointer{tokens: parts}, nil
}

// Get resolves the pointer in doc, a value from encoding/json (maps,
// slices, scalars). ok is false when the target does not exist.
func (p Pointer) Get(doc any) (value any, ok bool) {
	cur := doc
	for _, tok := range p.tokens {
		switch node := cur.(type) {
		case map[string]any:
			cur, ok = node[tok]
			if !ok {
				return nil, false
			}
		case []any:
			i, err := strconv.Atoi(tok)
			if err != nil || i < 0 || i >= len(node) || (len(tok) > 1 && tok[0] == '0') {
				return nil, false
			}
			cur = node[i]
		default:
			return nil, false
		}
	}
	return cur, true
}
