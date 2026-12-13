package config

import (
	"time"
)

// Client holds settings sent to browsers with the snapshot.
type Client struct {
	HiddenDisconnect time.Duration `yaml:"hidden_disconnect"` // 0: default
	Locale           string        `yaml:"locale"`            // BCP 47 tag; empty: English
}

const defaultHiddenDisconnect = 5 * time.Minute

// HiddenDisconnectOrDefault is how long a hidden page stays connected.
func (c Client) HiddenDisconnectOrDefault() time.Duration {
	if c.HiddenDisconnect == 0 {
		return defaultHiddenDisconnect
	}
	return c.HiddenDisconnect
}

// Public is the configuration browsers receive, never connections,
// addresses or credentials.
type Public struct {
	Client PublicClient `json:"client"`
}

// PublicClient carries client settings in protocol units.
type PublicClient struct {
	HiddenDisconnect int    `json:"hidden_disconnect"` // seconds
	Locale           string `json:"locale,omitempty"`
}

// Public returns the browser-facing configuration with defaults applied.
func (c Config) Public() Public {
	return Public{Client: PublicClient{
		HiddenDisconnect: int(c.Client.HiddenDisconnectOrDefault() / time.Second),
		Locale:           c.Client.Locale,
	}}
}
