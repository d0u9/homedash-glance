package plugin

import (
	"errors"
	"github.com/d0u9/homedash-glance/internal/regular"
	"regexp"
	"strings"
)

// The built module format allows literal sibling imports. This is a file
// allowlist for trusted bundles, not a sandbox for executing untrusted JS.
var tokens = regexp.MustCompile("(?s)//[^\\n]*|/\\*.*?\\*/|\x60(?:\\\\.|[^\x60\\\\])*\x60|\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*'|[a-zA-Z_$][a-zA-Z_$0-9]*|[^\\s]")
var sibling = regexp.MustCompile(`^\./[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.m?js$`)

func imports(code []byte) ([]string, error) {
	var result []string
	prev, before := "", ""
	declaration := false
	for _, token := range tokens.FindAllString(string(code), -1) {
		if strings.HasPrefix(token, "//") || strings.HasPrefix(token, "/*") {
			continue
		}
		if (token == "import" || token == "export") && prev != "." {
			declaration = true
		}
		if token == ";" {
			declaration = false
		}
		dynamic := before == "import" && prev == "("
		quoted := token[0] == '"' || token[0] == '\''
		if dynamic && !quoted {
			return nil, errors.New("nonliteral module import")
		}
		if quoted && (dynamic || prev == "import" || prev == "from" && declaration) {
			declaration = false
			target := token[1 : len(token)-1]
			switch target {
			case "react", "react/jsx-runtime", "@homedash/plugin-api":
			default:
				if !sibling.MatchString(target) {
					return nil, errors.New("forbidden import")
				}
				result = append(result, target[2:])
			}
		}
		before, prev = prev, token
	}
	return result, nil
}

func (l *loaded) modules(tree regular.Tree, file string) error {
	name := l.entry.ID + "/" + file
	if _, ok := l.files[name]; ok {
		return nil
	}
	data, err := tree.ReadFile(name)
	if err != nil {
		return errors.New("module unavailable")
	}
	l.files[name] = data
	children, err := imports(data)
	if err != nil {
		return err
	}
	for _, child := range children {
		if err := l.modules(tree, child); err != nil {
			return err
		}
	}
	return nil
}
