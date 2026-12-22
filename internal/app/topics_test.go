package app

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"testing/synctest"
	"time"

	"github.com/d0u9/homedash-glance/contracts"
	"github.com/d0u9/homedash-glance/internal/config"
	"github.com/d0u9/homedash-glance/internal/data"
	"github.com/d0u9/homedash-glance/internal/transport/httpapi"
)

// inProcess sends requests straight to a handler, so a test with a producer
// and a dashboard can run in a synctest bubble.
type inProcess struct{ http.Handler }

func (h inProcess) RoundTrip(r *http.Request) (*http.Response, error) {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, r)
	return rec.Result(), nil
}

// serveInProcess gives a handler an address without a network.
func serveInProcess(host string) func(http.Handler) (string, *http.Client) {
	return func(h http.Handler) (string, *http.Client) {
		return "http://" + host, &http.Client{Transport: inProcess{h}}
	}
}

// topicHub verifies each subscription and serves {"at": <its version>} at
// every topic.
type topicHub struct {
	dash *http.Client

	mu   sync.Mutex
	subs map[string]url.Values // subscribe form by topic path
	at   map[string]string     // version by topic path
}

func (h *topicHub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if r.Method == http.MethodGet {
		_, _ = fmt.Fprintf(w, `{"at":%q}`, h.at[r.URL.Path])
		return
	}
	_ = r.ParseForm()
	topic, _ := url.Parse(r.Form.Get("hub.topic"))
	h.subs[topic.Path] = r.Form
	w.WriteHeader(http.StatusAccepted)
	q := url.Values{"hub.challenge": {"c"}, "hub.lease_seconds": {"600"}}
	for _, k := range []string{"hub.request_id", "hub.mode", "hub.topic"} {
		q.Set(k, r.Form.Get(k))
	}
	time.AfterFunc(time.Millisecond, func() { // after the response
		if resp, err := h.dash.Get(r.Form.Get("hub.callback") + "?" + q.Encode()); err == nil {
			resp.Body.Close()
		}
	})
}

// publish gives topic a new version and pushes it, signed with the secret of
// the subscription to secretOf.
func (h *topicHub) publish(t *testing.T, topic, secretOf, at string, want int) {
	t.Helper()
	h.mu.Lock()
	h.at[topic] = at
	secret, callback := h.subs[secretOf].Get("hub.secret"), h.subs[topic].Get("hub.callback")
	h.mu.Unlock()
	body, ts := fmt.Sprintf(`{"at":%q}`, at), strconv.FormatInt(time.Now().Unix(), 10)
	mac := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(mac, "m.%s.%s", ts, body)
	req, err := http.NewRequest(http.MethodPost, callback, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("webhook-id", "m")
	req.Header.Set("webhook-timestamp", ts)
	req.Header.Set("webhook-signature", "v1,"+base64.StdEncoding.EncodeToString(mac.Sum(nil)))
	resp, err := h.dash.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != want {
		t.Fatalf("push of %s to %s answered %d, want %d", at, topic, resp.StatusCode, want)
	}
}

const joinTopics = `if .a.at > .b.at then error("a needs what b does not have yet") else
{contract: "homedash.sensor", contract_version: 1, data_version: (.a.at + "/" + .b.at),
 observed_at: null, max_silence_seconds: null, data: {groups: [], items: []}} end`

// startTopics runs a source over topics a and b, both at version 1.
func startTopics(t *testing.T, dir string) (*topicHub, *data.Service) {
	return serveTopics(t, dir, serveInProcess("producer.example.test"), serveInProcess("dash.example.test"))
}

type serve = func(http.Handler) (string, *http.Client)

func serveTopics(t *testing.T, dir string, producer, dash serve) (*topicHub, *data.Service) {
	hub := &topicHub{subs: map[string]url.Values{}, at: map[string]string{"/topics/a": "1", "/topics/b": "1"}}
	reg, err := contracts.NewRegistry(contracts.Files)
	if err != nil {
		t.Fatal(err)
	}
	silent := slog.New(slog.DiscardHandler)
	producerURL, toProducer := producer(hub)
	var handler http.Handler // set before anything subscribes
	dashURL, toDash := dash(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { handler.ServeHTTP(w, r) }))
	hub.dash = toDash
	built, err := buildSources(config.Config{
		Server: config.Server{CallbackBase: dashURL},
		Sources: map[string]config.Source{"both": {Contract: "homedash.sensor", Mapping: "join.jq", WebSub: &config.WebSub{
			Connection: "producer", Hub: "/hub", Topics: map[string]string{"a": "/topics/a", "b": "/topics/b"},
		}}},
	}, map[string]connection{"producer": {baseURL: producerURL, client: toProducer}},
		reg, dirs{mappings: dir}, silent)
	if err != nil {
		t.Fatal(err)
	}
	svc := data.NewService(built.specs, silent)
	handler = httpapi.New(svc, httpapi.Options{
		AllowedHosts: []string{"dash.example.test", "127.0.0.1"}, Static: fstest.MapFS{}, WebSub: built.callbacks,
	}).Handler
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); svc.Run(ctx) }()
	sub, _, err := svc.Subscribe()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { sub.Cancel(); cancel(); <-done })
	return hub, svc
}

func wantTopics(t *testing.T, svc *data.Service, version string, failing bool) {
	t.Helper()
	synctest.Wait()
	st := svc.Status().Sources["both"].State
	if st.Current == nil || st.Current.DataVersion != version || (st.LastError != nil) != failing {
		t.Fatalf("sample %+v, error %v; want version %s, failing %v", st.Current, st.LastError, version, failing)
	}
}

func joinDir(t *testing.T) string {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "join.jq"), []byte(joinTopics), 0o600); err != nil {
		t.Fatal(err)
	}
	return dir
}

// TestCombinedTopics runs one source over two subscriptions: each topic has
// its own callback and secret, and either one renews the sample.
func TestCombinedTopics(t *testing.T) {
	dir := joinDir(t)
	synctest.Test(t, func(t *testing.T) {
		hub, svc := startTopics(t, dir)
		time.Sleep(time.Second)
		wantTopics(t, svc, "1/1", false)
		hub.publish(t, "/topics/b", "/topics/b", "2", http.StatusNoContent)
		wantTopics(t, svc, "1/2", false)
		hub.publish(t, "/topics/a", "/topics/b", "2", http.StatusUnauthorized)
		wantTopics(t, svc, "1/2", false)
	})
}

// TestTopicsThatNeedEachOther: a body refused because another topic was not
// there yet is read again and accepted as soon as it is, before any backoff.
func TestTopicsThatNeedEachOther(t *testing.T) {
	dir := joinDir(t)
	synctest.Test(t, func(t *testing.T) {
		hub, svc := startTopics(t, dir)
		time.Sleep(time.Second)
		hub.publish(t, "/topics/a", "/topics/a", "2", http.StatusBadRequest)
		wantTopics(t, svc, "1/1", true)
		hub.publish(t, "/topics/b", "/topics/b", "2", http.StatusNoContent)
		time.Sleep(time.Second)
		wantTopics(t, svc, "2/2", false)
	})
}

// TestCombinedTopicsOverHTTP is the first read and a push over real servers.
func TestCombinedTopicsOverHTTP(t *testing.T) {
	overHTTP := func(h http.Handler) (string, *http.Client) {
		srv := httptest.NewServer(h)
		t.Cleanup(srv.Close)
		return srv.URL, &http.Client{}
	}
	hub, svc := serveTopics(t, joinDir(t), overHTTP, overHTTP)
	sub, _, err := svc.Subscribe()
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	deadline := time.After(10 * time.Second)
	wait := func(want string) {
		for {
			if c := svc.Status().Sources["both"].State.Current; c != nil && c.DataVersion == want {
				return
			}
			select {
			case <-sub.Notify():
				sub.Drain()
			case <-deadline:
				t.Fatalf("no version %s", want)
			}
		}
	}
	wait("1/1")
	hub.publish(t, "/topics/b", "/topics/b", "2", http.StatusNoContent)
	wait("1/2")
}
