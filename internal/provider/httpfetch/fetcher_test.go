package httpfetch

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/d0u9/homedash-glance/internal/data"
)

func TestFetch(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Header.Get("Authorization") != "Bearer tok":
			w.WriteHeader(http.StatusUnauthorized)
		case r.URL.Path == "/webhook/w" && r.URL.Query().Get("d") == "1":
			_, _ = w.Write([]byte(`{"t":1}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	f, err := New(NewClient(), srv.URL+"/", "/webhook/w?d=1", "tok")
	if err != nil {
		t.Fatal(err)
	}
	s, err := f.Fetch(context.Background())
	if err != nil || string(s.Payload) != `{"t":1}` {
		t.Fatalf("got %s, %v", s.Payload, err)
	}

	bad, _ := New(NewClient(), srv.URL, "/webhook/w?d=1", "wrong")
	_, err = bad.Fetch(context.Background())
	var ae *data.AcquisitionError
	if !errors.As(err, &ae) || ae.Code != data.CodeHTTPStatus || ae.Message != "status 401" {
		t.Fatalf("got %v", err)
	}
}

func TestUnreachable(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	url := srv.URL
	srv.Close()
	f, _ := New(NewClient(), url, "/x", "")
	_, err := f.Fetch(context.Background())
	var ae *data.AcquisitionError
	if !errors.As(err, &ae) || ae.Code != data.CodeUnreachable {
		t.Fatalf("got %v", err)
	}
}
