package main

import (
	"strings"
	"testing"
)

func TestMeshDiagnostics(t *testing.T) {
	b := bridge{config: config{Mesh: true, Slot: 2, Protocol: "TCP+UDP"}, peers: []*bridge{{}, {}}}
	b.peers[0].requests.Store(4)
	b.peers[1].requests.Store(5)
	b.peers[0].replies.Store(2)
	b.peers[1].replies.Store(3)
	if s := b.discoveryStatus(); !strings.Contains(s, "收到请求 9 · 返回游戏 5") {
		t.Fatal(s)
	}
	// One multicast request may result in responses from several players.
	b.Mindustry = true
	b.requests.Store(1)
	if s := b.discoveryStatus(); !strings.Contains(s, "收到请求 10 · 返回游戏 5") {
		t.Fatal(s)
	}
}
