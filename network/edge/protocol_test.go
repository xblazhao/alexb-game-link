package main

import (
	"bytes"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/netip"
	"strings"
	"testing"
	"time"
)

func TestGameProtocols(t *testing.T) {
	for _, protocol := range []string{"TCP", "UDP", "TCP+UDP"} {
		t.Run(protocol, func(t *testing.T) {
			w, endpoint, server := runHub(t)
			port := testPort(t)
			keys := [2]*ecdh.PrivateKey{}
			nodes := [2]bridge{}
			var settings []map[string]any
			for i := range keys {
				key, err := ecdh.X25519().GenerateKey(rand.Reader)
				if err != nil {
					t.Fatal(err)
				}
				keys[i] = key
				settings = append(settings, map[string]any{"key": hex.EncodeToString(key.PublicKey().Bytes()), "room": 17, "slot": i + 2, "mesh": true, "port": port, "protocol": protocol})
			}
			if err := json.NewEncoder(w).Encode(settings); err != nil {
				t.Fatal(err)
			}
			for i := range nodes {
				node := &nodes[i]
				node.config = config{Room: 17, Slot: i + 2, Port: port, Mesh: true, Protocol: protocol, Server: server}
				device, err := node.start(endpoint, keys[i])
				if err != nil {
					t.Fatal(err)
				}
				t.Cleanup(device.Close)
				game := netip.AddrPortFrom(netip.AddrFrom4([4]byte{127, 0, 1, byte(i + 2)}), port)
				if err := node.serveMesh(game); err != nil {
					t.Fatal(err)
				}
				t.Cleanup(node.closeListeners)
				for _, p := range node.peers {
					if p.local.Port() == port || (p.tcp != nil) != strings.Contains(protocol, "TCP") || (p.game != nil) != strings.Contains(protocol, "UDP") {
						t.Fatalf("endpoint %s violates %s", p.local, protocol)
					}
				}
				if i == 1 {
					// The game may start after the tunnel has already connected.
					if strings.Contains(protocol, "TCP") {
						l, err := net.Listen("tcp4", game.String())
						if err != nil {
							t.Fatal(err)
						}
						defer l.Close()
						go func() {
							c, err := l.Accept()
							if err != nil {
								return
							}
							defer c.Close()
							io.Copy(c, c)
						}()
					}
					if strings.Contains(protocol, "UDP") {
						pc, err := net.ListenPacket("udp4", game.String())
						if err != nil {
							t.Fatal(err)
						}
						defer pc.Close()
						go func() {
							buf := make([]byte, 1500)
							for {
								n, from, err := pc.ReadFrom(buf)
								if err != nil {
									return
								}
								pc.WriteTo(buf[:n], from)
							}
						}()
					}
				}
			}
			time.Sleep(500 * time.Millisecond)
			dst := nodes[0].peers[0].local
			if strings.Contains(protocol, "TCP") {
				c, e := net.DialTimeout("tcp4", dst.String(), 3*time.Second)
				if e != nil {
					t.Fatal(e)
				}
				defer c.Close()
				c.SetDeadline(time.Now().Add(4 * time.Second))
				buf := bytes.Repeat([]byte("Game traffic"), 4096)
				if _, err := c.Write(buf); err != nil {
					t.Fatal(err)
				}
				data := make([]byte, len(buf))
				if _, err := io.ReadFull(c, data); err != nil || !bytes.Equal(buf, data) {
					t.Fatal("TCP payload", err)
				}
			}
			if strings.Contains(protocol, "UDP") {
				for _, ip := range []net.IP{net.IPv4(127, 0, 0, 1), net.IPv4(127, 0, 2, 7)} {
					c, e := net.DialUDP("udp4", &net.UDPAddr{IP: ip}, net.UDPAddrFromAddrPort(dst))
					if e != nil {
						t.Fatal(e)
					}
					defer c.Close()
					c.SetDeadline(time.Now().Add(3 * time.Second))
					for i := 0; i < 24; i++ {
						buf := bytes.Repeat([]byte{byte(i), ip.To4()[3]}, 560)
						if _, err := c.Write(buf); err != nil {
							t.Fatal(err)
						}
						got := make([]byte, len(buf)+1)
						n, err := c.Read(got)
						if err != nil || !bytes.Equal(got[:n], buf) {
							t.Fatalf("UDP return to %s: %v", ip, err)
						}
					}
				}
			}
		})
	}
}
