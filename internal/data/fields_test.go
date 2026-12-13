package data

import "testing"

func TestFieldsAdapt(t *testing.T) {
	raw := []byte(`{"main":{"temp":21.5,"big":12345678901234567890},"weather":[{"main":"<Rain>"}],"secret":"x"}`)
	f, err := FieldMap(map[string]string{"t": "/main/temp", "big": "/main/big", "c": "/weather/0/main", "gone": "/nope"})
	if err != nil {
		t.Fatal(err)
	}
	got, err := f.adapt(raw)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"big":12345678901234567890,"c":"<Rain>","t":21.5}`
	if string(got) != want {
		t.Fatalf("got %s, want %s", got, want)
	}
	all, _ := AllFields().adapt(raw)
	if string(all) != string(raw) {
		t.Fatalf("all changed the bytes: %s", all)
	}
}
