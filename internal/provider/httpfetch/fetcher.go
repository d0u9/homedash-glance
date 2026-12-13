// Package httpfetch pulls JSON over HTTP for pull sources.
package httpfetch

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
)

// NewClient returns the client one Connection shares. It ignores proxy
// environment variables and refuses redirects to another host.
func NewClient() *http.Client {
	return &http.Client{
		Transport: &http.Transport{
			Proxy:               nil,
			MaxIdleConnsPerHost: 4,
			IdleConnTimeout:     90 * time.Second,
		},
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if req.URL.Host != via[0].URL.Host {
				return errors.New("redirect to another host refused")
			}
			if len(via) >= 5 {
				return errors.New("too many redirects")
			}
			return nil
		},
	}
}

// Fetcher performs GET requests against one resolved URL.
type Fetcher struct {
	client *http.Client
	url    string
	token  string
}

// New resolves path against baseURL. It makes no request.
func New(client *http.Client, baseURL, path, token string) (*Fetcher, error) {
	base, err := url.Parse(baseURL)
	if err != nil {
		return nil, err
	}
	ref, err := url.Parse(path)
	if err != nil {
		return nil, err
	}
	return &Fetcher{client: client, url: base.ResolveReference(ref).String(), token: token}, nil
}

// Fetch implements data.Fetcher. Error messages never include the URL,
// query or token.
func (f *Fetcher) Fetch(ctx context.Context) (data.Sample, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, f.url, nil)
	if err != nil {
		return data.Sample{}, err
	}
	req.Header.Set("Accept", "application/json")
	if f.token != "" {
		req.Header.Set("Authorization", "Bearer "+f.token)
	}
	resp, err := f.client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return data.Sample{}, ctx.Err()
		}
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeUnreachable, Message: "connection failed"}
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeHTTPStatus, Message: fmt.Sprintf("status %d", resp.StatusCode)}
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, data.MaxEntryBytes+1))
	if err != nil {
		if ctx.Err() != nil {
			return data.Sample{}, ctx.Err()
		}
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeUnreachable, Message: "reading the response failed"}
	}
	if len(body) > data.MaxEntryBytes {
		return data.Sample{}, &data.AcquisitionError{Code: data.CodeTooLarge, Message: "response exceeds the size limit"}
	}
	return data.Sample{Payload: body}, nil
}
