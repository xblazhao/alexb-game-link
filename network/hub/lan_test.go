package main

import (
	"encoding/binary"
	"testing"
)

func TestDiscoveryChannel(t *testing.T) {
	for _, game := range []uint16{7777, 39771, 39772} {
		r := newRouter()
		p := peer{Room: 1, Slot: 2, Port: game, Mesh: true, LAN: true, Protocol: "TCP"}
		r.routes[258] = p
		p.Slot = 3
		r.routes[259] = p
		control := uint16(39771)
		if game == control {
			control++
		}
		frame := testFrame(258, 259, control, control, 17, false)
		binary.BigEndian.PutUint16(frame[24:], 20)
		copy(frame[28:], "ALD1")
		frame[32] = 1
		if !r.allowed(frame, 1) || len(r.replies) != 0 {
			t.Fatal("framed discovery did not use separate channel")
		}
		for _, i := range []int{14, 15, 18, 19, 20, 22, 25, 28, 32} {
			frame[i] ^= 0xff
			if r.allowed(frame, 1) {
				t.Fatal("invalid frame", i)
			}
			frame[i] ^= 0xff
		}
		p.LAN = false
		r.routes[259] = p
		if r.allowed(frame, 1) || r.allowed(testFrame(258, 259, 30000, game, 17, false), 1) {
			t.Fatal("unauthorized UDP")
		}
	}
}
