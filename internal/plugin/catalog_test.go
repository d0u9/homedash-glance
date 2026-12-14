package plugin

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/d0u9/homedash-glance/contracts"
)

func registry(t *testing.T) contracts.Registry {
	t.Helper()
	r, err := contracts.NewRegistry(contracts.Files)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestManifestVectors(t *testing.T) {
	r := registry(t)
	raw, err := os.ReadFile("../../contracts/plugin/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Directory, Result string
		Manifest          json.RawMessage
	}
	if err := json.Unmarshal(raw, &cases); err != nil || len(cases) == 0 {
		t.Fatal(err)
	}
	h, err := hostAPI()
	if err != nil {
		t.Fatal(err)
	}
	apiVersion := h.API
	for _, v := range cases {
		c := manifest(r, apiVersion, v.Directory, v.Manifest)
		got := "ok"
		if c.err != nil {
			got, _, _ = strings.Cut(c.err.Error(), ":")
		}
		if got != v.Result {
			t.Errorf("got %s want %s", got, v.Result)
		}
	}
}
func put(t *testing.T, dir, name, data string) {
	t.Helper()
	p := filepath.Join(dir, name)
	if err := os.MkdirAll(filepath.Dir(p), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
}
func TestPluginRegistration(t *testing.T) {
	dir := t.TempDir()
	base := `{"id":"example","version":"1.0.0","api_version":1,"widgets":["time"],"kinds":[]}`
	put(t, dir, "example/plugin.json", base)
	put(t, dir, "example/index.js", "export default {}")
	put(t, dir, "other/plugin.json", strings.ReplaceAll(strings.ReplaceAll(base, "example", "other"), "version\":1", "version\":2"))
	r := registry(t)
	c, err := Load(dir, r)
	if err != nil || len(c.Entries()) != 1 || len(c.Statuses()) != 2 || !c.Rejected("other.tick") {
		t.Fatalf("%v %+v", err, c)
	}
	if msg := *c.Statuses()[1].Error; !strings.Contains(msg, "plugin 2, host 1") {
		t.Fatal(msg)
	}
	put(t, dir, "other/plugin.json", base)
	if _, err = Load(dir, r); err == nil || !strings.Contains(err.Error(), "example and other") {
		t.Fatal(err)
	}
	put(t, dir, "other/plugin.json", strings.ReplaceAll(strings.ReplaceAll(base, "example", "homedash"), "[]", `["calendar"]`))
	if err := os.Rename(filepath.Join(dir, "other"), filepath.Join(dir, "homedash")); err != nil {
		t.Fatal(err)
	}
	if _, err = Load(dir, r); err == nil || !strings.Contains(err.Error(), "homedash.calendar") {
		t.Fatal(err)
	}
}

func TestPluginConflicts(t *testing.T) {
	for _, section := range []string{"widgets", "kinds"} {
		dir := t.TempDir()
		m := map[string]any{"id": "example", "version": "1.0.0", "api_version": 1, "widgets": []string{}, "kinds": []string{}}
		m[section] = []string{"tick", "tick"}
		body, marshalErr := json.Marshal(m)
		if marshalErr != nil {
			t.Fatal(marshalErr)
		}
		put(t, dir, "example/plugin.json", string(body))
		_, err := Load(dir, registry(t))
		if err == nil || !strings.Contains(err.Error(), section+"[0]") || !strings.Contains(err.Error(), section+"[1]") {
			t.Fatal(err)
		}
	}
}

func TestRecipeOutputMustPassContract(t *testing.T) {
	dir := t.TempDir()
	put(t, dir, "example/plugin.json", `{"id":"example","version":"1.0.0","api_version":1,"widgets":[],"kinds":[]}`)
	put(t, dir, "example/index.js", "export default {}")
	put(t, dir, "example/recipes/bad/bad.jq", `{contract: "homedash.sensor", data: .}`)
	put(t, dir, "example/recipes/bad/input.json", `{}`)
	c, err := Load(dir, registry(t))
	if err != nil || len(c.Entries()) != 0 || !strings.HasPrefix(*c.Statuses()[0].Error, "recipe bad: output on input.json") {
		t.Fatalf("%v %+v", err, c.Statuses())
	}
}
