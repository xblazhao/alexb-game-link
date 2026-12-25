package main

import (
	"bytes"
	"encoding/binary"
	"io"
	"net"
	"net/netip"
	"runtime"
	"strings"
	"testing"
	"time"
)

func terrariaPacket(port uint16, world, owner string) []byte {
	buf := binary.LittleEndian.AppendUint32(nil, 1010)
	buf = binary.LittleEndian.AppendUint32(buf, uint32(port))
	for _, s := range []string{world, owner} {
		buf = binary.AppendUvarint(buf, uint64(len(s)))
		buf = append(buf, s...)
	}
	return append(buf, 0x68, 0x10, 1, 2, 0, 0, 0, 8, 1)
}

func TestTerrariaPacket(t *testing.T) {
	base := terrariaPacket(7777, strings.Repeat("界", 45), "")
	for _, flags := range [][]byte{nil, {1}, {0, 1}} {
		if !validTerraria(append(bytes.Clone(base), flags...), 7777) {
			t.Fatal("rejected valid UTF-8 or optional flags")
		}
	}
	for n := 0; n < len(base); n++ {
		if validTerraria(base[:n], 7777) {
			t.Fatal("accepted truncated packet", n)
		}
	}
	for _, bad := range [][]byte{
		terrariaPacket(7777, "", ""), terrariaPacket(12345, "a", "b"),
		terrariaPacket(7777, string([]byte{255}), "b"), append(bytes.Clone(base), 2),
		append(bytes.Clone(base), 0, 1, 0),
	} {
		if validTerraria(bad, 7777) {
			t.Fatal("accepted invalid packet")
		}
	}
	for _, i := range []int{0, 6, 8, len(base) - 7, len(base) - 1} {
		bad := bytes.Clone(base)
		bad[i] = 255
		if validTerraria(bad, 7777) {
			t.Fatal("accepted malformed field", i)
		}
	}
	c := config{LanMode: "terraria", Protocol: "TCP", Mesh: true, Port: 7777, LanPort: 8888}
	if !c.validLAN() {
		t.Fatal("bad fixture")
	}
	c.LanGroup = "239.1.2.3"
	if c.validLAN() {
		t.Fatal("accepted group")
	}
	c.LanGroup = ""
	c.LanPort = 7777
	if c.validLAN() {
		t.Fatal("accepted wrong UDP port")
	}
	c.LanPort = 8888
	c.Protocol = "UDP"
	if c.validLAN() {
		t.Fatal("accepted UDP-only Terraria")
	}
}

func TestTerrariaBidirectional(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("tested on Winsock")
	}
	c := config{LanMode: "terraria", Protocol: "TCP", Mesh: true, Room: 22, Port: testPort(t), LanPort: 8888}
	// Keep the user's real Terraria world and broadcast port untouched.
	discoveryPort := testPort(t)
	// A single test machine has one set of NICs. Change which local agent
	// captures the broadcast when reversing the role of the host.
	pair := lanPairAt(t, c, discoveryPort)
	for i, host := range pair {
		guest := pair[1-i]
		guest.lan.mu.Lock()
		guest.lan.stopCapture()
		guest.lan.mu.Unlock()
		host.lan.update(false, false)
		if len(host.lan.capture) == 0 {
			t.Skip("no broadcast interface")
		}
		func() {
			gameEndpoint := netip.AddrPortFrom(host.lan.destination.Addr(), c.Port)
			server, e := net.Listen("tcp4", gameEndpoint.String())
			if e != nil {
				t.Fatal(e)
			}
			defer server.Close()
			go func() {
				conn, e := server.Accept()
				if e != nil {
					return
				}
				defer conn.Close()
				conn.Write([]byte{byte(host.Slot)})
			}()
			listener, e := net.ListenUDP("udp4", net.UDPAddrFromAddrPort(guest.lan.destination))
			if e != nil {
				t.Fatal(e)
			}
			defer listener.Close()
			world := terrariaPacket(c.Port, "好友世界", "玩家")
			target := &net.UDPAddr{IP: net.IPv4bcast, Port: int(discoveryPort)}
			for range 2 {
				sender, e := net.ListenUDP("udp4", nil)
				if e != nil {
					t.Fatal(e)
				}
				_, e = sender.WriteToUDP(world, target)
				sender.Close()
				if e != nil {
					t.Fatal(e)
				}
			}
			var data [512]byte
			listener.SetReadDeadline(time.Now().Add(3 * time.Second))
			n, from, e := listener.ReadFromUDPAddrPort(data[:])
			if e != nil {
				t.Fatalf("no ad: %v %s %s", e, host.discoveryStatus(), guest.discoveryStatus())
			}
			mapped := guest.lan.peersBySlot[host.Slot].local
			if from != mapped || !bytes.Equal(data[:n], terrariaPacket(mapped.Port(), "好友世界", "玩家")) {
				t.Fatalf("wrong endpoint %s %x", from, data[:n])
			}
			join := netip.AddrPortFrom(from.Addr(), uint16(binary.LittleEndian.Uint32(data[4:8])))
			stream, e := net.DialTimeout("tcp4", join.String(), 2*time.Second)
			if e != nil {
				t.Fatal(e)
			}
			defer stream.Close()
			stream.SetReadDeadline(time.Now().Add(3 * time.Second))
			if _, e = io.ReadFull(stream, data[:1]); e != nil || data[0] != byte(host.Slot) {
				t.Fatalf("wrong game server %v %v", data[0], e)
			}
			listener.SetReadDeadline(time.Now().Add(120 * time.Millisecond))
			if n, from, e = listener.ReadFromUDPAddrPort(data[:]); e == nil || host.lan.sent.Load() != 1 {
				t.Fatalf("duplicate ad slot %d sent %d delivered %d %s %v %x", host.Slot, host.lan.sent.Load(), guest.lan.delivered.Load(), from, e, data[:n])
			}
			t.Logf("slot %d saw %s and joined slot %d", guest.Slot, join, host.Slot)
		}()
	}
}
