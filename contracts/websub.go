package contracts

import (
	"encoding/json"
	"fmt"
)

// LeaseBounds describes the granted seconds after decimal wire decoding.
type LeaseBounds struct {
	Minimum int
	Maximum int
}

// WebSubLease reads the bounds from the same schema distributed to hubs.
func WebSubLease() (LeaseBounds, error) {
	var schema struct {
		Defs struct{ GrantedSeconds LeaseBounds } `json:"$defs"`
	}
	raw, err := Files.ReadFile("websub/schema.json")
	if err != nil {
		return LeaseBounds{}, err
	}
	if err = json.Unmarshal(raw, &schema); err != nil {
		return LeaseBounds{}, err
	}
	bounds := schema.Defs.GrantedSeconds
	if bounds.Minimum <= 0 || bounds.Maximum < bounds.Minimum {
		return LeaseBounds{}, fmt.Errorf("invalid WebSub grant bounds")
	}
	return bounds, nil
}
