package httpapi

import "net/http"

// WebSubCallback is one subscription's WebSub endpoint: verification (GET) and
// signed pushes (POST). The provider implements it.
type WebSubCallback interface {
	ServeVerify(http.ResponseWriter, *http.Request)
	ServePush(http.ResponseWriter, *http.Request)
}

const webSubPrefix = "/api/v1/websub/"

// CallbackPath is the path a hub calls back for source, or for one named
// input of a source that combines several; input is empty otherwise. It is the
// only place that spells the route, so subscribe requests and routing agree.
func CallbackPath(source, input string) string {
	if input == "" {
		return webSubPrefix + source
	}
	return webSubPrefix + source + "/" + input
}

func (a *api) webSub(w http.ResponseWriter, r *http.Request) {
	cb, ok := a.opts.WebSub[CallbackPath(r.PathValue("source"), r.PathValue("input"))]
	if !ok {
		a.notFoundJSON(w, r)
		return
	}
	if r.Method == http.MethodGet {
		cb.ServeVerify(w, r)
		return
	}
	cb.ServePush(w, r)
}
