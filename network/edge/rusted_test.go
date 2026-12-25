package main

import (
	"bytes"
	"encoding/binary"
	"testing"
)

func rustedPacket(port uint16) []byte {
	tag := func(s string) []byte { return append(binary.BigEndian.AppendUint16(nil, uint16(len(s))), s...) }
	data := tag("com.corrodinggames.rts")
	data = binary.BigEndian.AppendUint32(data, 176)
	data = binary.BigEndian.AppendUint32(data, 0)
	if port == 0 {
		return append(data, tag("ping")...)
	}
	return binary.BigEndian.AppendUint32(append(data, tag("pong")...), uint32(port))
}

func TestRustedPackets(t *testing.T) {
	ping, pong := rustedPacket(0), rustedPacket(5123)
	if !validRusted(ping, 0) || !validRusted(pong, 5123) || validRusted(pong, 5005) || validRusted(ping, 5123) || validRusted(pong, 0) {
		t.Fatal("wrong port or message type")
	}
	for n := 0; n < len(pong); n++ {
		if validRusted(pong[:n], 5123) {
			t.Fatal("truncated pong", n)
		}
	}
	for _, i := range []int{0, 1, 2, 24, 30, 32, 35, len(pong) - 1} {
		bad := bytes.Clone(pong)
		bad[i] ^= 255
		if validRusted(bad, 5123) {
			t.Fatal("malformed pong", i)
		}
	}
	c := config{LanMode: "rusted", Protocol: "TCP+UDP", Port: 5123, Mesh: true, LanPort: 5005}
	if !c.validLAN() {
		t.Fatal("rejected preset")
	}
	c.LanGroup = "239.2.3.4"
	if c.validLAN() {
		t.Fatal("accepted multicast")
	}
	c.LanGroup = ""
	c.LanPort = 5123
	if c.validLAN() {
		t.Fatal("missing fixed discovery port")
	}
}
