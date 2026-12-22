package httpapi

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/d0u9/homedash-glance/internal/data"
	"github.com/d0u9/homedash-glance/internal/plugin"
)

// statusDTO answers GET /api/v1/status for operators. Reading it does not
// subscribe, so sources stay inactive while no browser is connected.
type statusDTO struct {
	Plugins    []plugin.Status            `json:"plugins"`
	ServerTime time.Time                  `json:"server_time"`
	BuildID    string                     `json:"build_id"`
	Clients    int                        `json:"clients"`
	Active     bool                       `json:"active"`
	Sources    map[string]sourceStatusDTO `json:"sources"`
}

// sourceStatusDTO is the browser's sourceDTO plus what an operator needs
// to see why a source is not delivering.
type sourceStatusDTO struct {
	sourceDTO
	Contract        string  `json:"contract"`
	ContractVersion int     `json:"contract_version"`
	DataVersion     *string `json:"data_version"`
	Expired         bool    `json:"expired"`
	Failures        int     `json:"failures"`
	// Inputs is each topic of a source with several, by name; else null.
	Inputs map[string]inputStatusDTO `json:"inputs"`
}

type inputStatusDTO struct {
	Error    *errorDTO `json:"error"`
	Failures int       `json:"failures"`
}

func toInputStatusDTOs(inputs map[string]data.InputStatus) map[string]inputStatusDTO {
	if inputs == nil {
		return nil
	}
	out := make(map[string]inputStatusDTO, len(inputs))
	for name, in := range inputs {
		out[name] = inputStatusDTO{Error: toErrorDTO(in.LastError), Failures: in.Failures}
	}
	return out
}

func (a *api) status(w http.ResponseWriter, _ *http.Request) {
	st := a.svc.Status()
	now := time.Now()
	out := statusDTO{
		Plugins:    a.opts.Plugins.Statuses(),
		ServerTime: now.UTC(),
		BuildID:    a.opts.BuildID,
		Clients:    st.Clients,
		Active:     st.Active,
		Sources:    make(map[string]sourceStatusDTO, len(st.Sources)),
	}
	for id, s := range st.Sources {
		var dv *string
		if c := s.State.Current; c != nil {
			dv = &c.DataVersion
		}
		out.Sources[id] = sourceStatusDTO{
			sourceDTO:       toSourceDTO(s.State),
			Contract:        s.Contract,
			ContractVersion: s.ContractVersion,
			DataVersion:     dv,
			Expired:         s.Expired(now),
			Failures:        s.Failures,
			Inputs:          toInputStatusDTOs(s.Inputs),
		}
	}
	a.writeJSON(w, out)
}

func (a *api) writeJSON(w http.ResponseWriter, out any) {
	w.Header().Set("Cache-Control", "no-store")
	body, err := json.Marshal(out)
	if err != nil {
		http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, err = w.Write(body)
	a.delivered(err)
}
