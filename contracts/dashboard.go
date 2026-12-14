package contracts

import (
	"encoding/json"
	"fmt"
)

// Shape is a widget size in cells: w across, h down.
type Shape struct {
	W int `json:"w"`
	H int `json:"h"`
}

// PageCells is the widget size table shared by the configuration and
// plugin contracts: each size's shape and the page's shape.
type PageCells struct {
	Shapes map[string]Shape `json:"x-shapes"`
	Page   Shape            `json:"x-page"`
}

// Capacity is the cells one page holds.
func (p PageCells) Capacity() int {
	return p.Page.W * p.Page.H
}

// Cells is the cells a size takes, or 0 for an unknown size.
func (p PageCells) Cells(size string) int {
	s := p.Shapes[size]
	return s.W * s.H
}

// WidgetSizes reads the size table from the common schema.
func WidgetSizes() (PageCells, error) {
	var schema struct {
		Defs struct {
			WidgetSize PageCells `json:"WidgetSize"`
		} `json:"$defs"`
	}
	raw, err := Files.ReadFile("common/schema.json")
	if err != nil {
		return PageCells{}, err
	}
	if err = json.Unmarshal(raw, &schema); err != nil {
		return PageCells{}, err
	}
	sizes := schema.Defs.WidgetSize
	if sizes.Capacity() <= 0 || len(sizes.Shapes) == 0 {
		return PageCells{}, fmt.Errorf("invalid widget size table")
	}
	return sizes, nil
}
