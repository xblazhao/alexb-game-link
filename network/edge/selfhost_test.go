package main

import "testing"

func TestSelfHostedEndpoints(t *testing.T) {
	c := config{Site: "https://play.example:8443", WGHost: "tunnel.example", WGPort: 42000}
	endpoint, err := c.wireGuardEndpoint()
	if err != nil || endpoint != "tunnel.example:42000" {
		t.Fatalf("endpoint %q, error %v", endpoint, err)
	}
	b := bridge{config: c}
	if got := b.siteURL("/room-wire"); got != "https://play.example:8443/room-wire" {
		t.Fatalf("site URL %q", got)
	}
	c.Site = "http://play.example:8787"
	if !c.validPublicEndpoint() {
		t.Fatal("HTTP rejected")
	}
	for _, invalid := range []config{
		{Site: "ftp://play.example", WGHost: "tunnel.example", WGPort: 51820},
		{Site: "https://user@play.example", WGHost: "tunnel.example", WGPort: 51820},
		{Site: "https://play.example/path", WGHost: "tunnel.example", WGPort: 51820},
		{Site: "https://play.example", WGHost: "", WGPort: 51820},
		{Site: "https://play.example", WGHost: "tunnel.example", WGPort: 0},
	} {
		if invalid.validPublicEndpoint() {
			t.Fatalf("accepted invalid endpoint %+v", invalid)
		}
	}
}
