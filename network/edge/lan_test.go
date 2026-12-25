package main

import (
	"bytes"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/netip"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestLANRules(t *testing.T) {
	c := config{Mesh: true, Protocol: "TCP+UDP", Port: 39771, LanMode: "query", LanPort: 2001, LanGroup: "239.30.10.8"}
	if !c.validLAN() || c.channelPort() != 39772 {
		t.Fatal("bad channel allocation")
	}
	for _, p := range []uint16{0, 80, 1023, 1900, 3702, 5353, 5355, 17500} {
		invalid := c
		invalid.LanPort = p
		if invalid.validLAN() {
			t.Fatal("unsafe port", p)
		}
	}
	for _, g := range []string{"224.0.0.251", "127.0.0.1", "ff02::1", "255.255.255.255", "224.0.1.x", "240.0.1.1"} {
		invalid := c
		invalid.LanGroup = g
		if invalid.validLAN() {
			t.Fatal("unsafe group", g)
		}
	}
	if javaAnnouncement([]byte("[MOTD]World[/MOTD][AD]45000[/AD]"), 45001, 20000) != nil || javaAnnouncement([]byte("[MOTD][AD]4444[/AD][/MOTD][AD]45000[/AD]"), 45000, 20000) != nil {
		t.Fatal("wrong game/ambiguous advertisement")
	}
	for n := 0; n < 35; n++ {
		if bedrockReply(make([]byte, n), 20000) != nil || bedrockQuery(make([]byte, n)) {
			t.Fatal("invalid raknet")
		}
	}
}

func lanPair(t *testing.T, c config) [2]*bridge {
	t.Helper()
	return lanPairAt(t, c, c.LanPort)
}

func lanPairAt(t *testing.T, c config, capturePort uint16) [2]*bridge {
	t.Helper()
	w, endpoint, server := runHub(t)
	var keys [2]*ecdh.PrivateKey
	var pair [2]*bridge
	var members []map[string]any
	c.Server = server
	for i := range pair {
		keys[i], _ = ecdh.X25519().GenerateKey(rand.Reader)
		c.Slot = i + 2
		pair[i] = &bridge{config: c}
		members = append(members, map[string]any{"key": hex.EncodeToString(keys[i].PublicKey().Bytes()), "slot": i + 2, "protocol": c.Protocol, "port": c.Port, "room": c.Room, "mesh": true, "lan": true})
	}
	if err := json.NewEncoder(w).Encode(members); err != nil {
		t.Fatal(err)
	}
	for i, b := range pair {
		d, err := b.start(endpoint, keys[i])
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(d.Close)
		game := netip.AddrPortFrom(netip.AddrFrom4([4]byte{127, 0, 1, byte(i + 2)}), c.Port)
		if capturePort == c.LanPort {
			err = b.serveMesh(game)
		} else if err = b.servePeers(game); err == nil {
			b.startLAN(netip.AddrPortFrom(game.Addr(), capturePort))
		}
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(b.closeListeners)
		if b.lan == nil || b.lan.channel == nil {
			t.Fatal("missing channel")
		}
	}
	time.Sleep(500 * time.Millisecond)
	return pair
}

func TestLANForwarding(t *testing.T) {
	for _, mode := range []string{"query", "bedrock", "bedrock-custom", "rusted", "java", "announce"} {
		t.Run(mode, func(t *testing.T) {
			port := testPort(t)
			c := config{Mesh: true, Room: 21, Protocol: "TCP", Port: port, LanMode: mode, LanPort: testPort(t), LanGroup: "239.203.45.44"}
			switch mode {
			case "java":
				c.LanPort = 4445
				c.LanGroup = "224.0.2.60"
			case "rusted":
				c.Protocol = "TCP+UDP"
				c.LanPort = 5005
				c.LanGroup = ""
			case "bedrock", "bedrock-custom":
				c.LanMode = "bedrock"
				c.Protocol = "UDP"
				c.LanPort = port
				c.LanGroup = ""
				if mode == "bedrock-custom" {
					c.LanPort = 19132
				}
			}
			discovery := c.LanPort
			if mode == "bedrock-custom" || mode == "rusted" || mode == "java" {
				// Test protocol-specific fixed ports on isolated sockets.
				discovery = testPort(t)
			}
			pair := lanPairAt(t, c, discovery)
			l, r := pair[0], pair[1]
			if mode == "bedrock" {
				if len(l.lan.capture) != 0 || len(r.lan.capture) != 0 {
					t.Fatal("automatically occupied game port")
				}
				if runtime.GOOS == "windows" {
					l.lan.update(false, true)
					if !strings.Contains(l.discoveryStatus(), "已开启") {
						t.Fatal(l.discoveryStatus())
					}
					l.lan.update(false, false)
					if len(l.lan.capture) != 0 {
						t.Fatal("search not released")
					}
					l.lan.update(false, true)
				}
			}
			if runtime.GOOS == "windows" && len(l.lan.capture) == 0 && !l.lan.announce {
				t.Fatal("no capture:", l.lan.status())
			}
			query := []byte("custom LAN search")
			answer := []byte("my world")
			expected := answer
			dst := l.peers[0].local
			if c.LanMode == "bedrock" {
				query = make([]byte, 33)
				query[0] = 1
				copy(query[9:], rakMagic)
				pong := func(p uint16) []byte {
					buf := make([]byte, 35)
					buf[0] = 0x1c
					copy(buf[17:], rakMagic)
					buf = append(buf, fmt.Sprintf("MCPE;game;123;1.2.3;1;4;234;world;survival;1;%d;19133;", p)...)
					binary.BigEndian.PutUint16(buf[33:], uint16(len(buf)-35))
					return buf
				}
				answer = pong(port)
				expected = pong(dst.Port())
			}
			if mode == "rusted" {
				query = rustedPacket(0)
				answer = rustedPacket(port)
				expected = rustedPacket(dst.Port())
			}
			if mode == "java" {
				ad := func(p uint16) []byte { return []byte(fmt.Sprintf("[MOTD]测试世界[/MOTD][AD]%d[/AD]", p)) }
				answer = ad(port)
				expected = ad(dst.Port())
			}
			var game, client *net.UDPConn
			var err error
			if mode == "java" || mode == "announce" {
				client, err = net.ListenUDP("udp4", net.UDPAddrFromAddrPort(l.lan.destination))
				if err != nil {
					t.Fatal(err)
				}
				defer client.Close()
				if mode == "java" {
					r.lan.publish(port, []byte("[MOTD]bad[/MOTD][AD]22[/AD]"))
					if r.lan.sent.Load() != 0 || !strings.Contains(r.discoveryStatus(), "22 重建房间") {
						t.Fatal("forwarded wrong port")
					}
					r.lan.mu.Lock()
					r.lan.javaUntil = time.Now().Add(-time.Second)
					r.lan.mu.Unlock()
					if strings.Contains(r.discoveryStatus(), "重建房间") {
						t.Fatal("stale mismatched port")
					}
					r.lan.publish(port, []byte("[MOTD]bad[/MOTD][AD]22[/AD]"))
				}
				if mode == "java" && runtime.GOOS == "windows" {
					// NICs are shared by the two emulated machines. The
					// advertising side must own this multicast receiver.
					l.lan.mu.Lock()
					l.lan.stopCapture()
					l.lan.mu.Unlock()
					r.lan.update(false, false)
					sender, e := net.ListenUDP("udp4", nil)
					if e != nil {
						t.Fatal(e)
					}
					defer sender.Close()
					for range 2 {
						if _, e = sender.WriteToUDP(answer, &net.UDPAddr{IP: net.ParseIP(c.LanGroup), Port: int(discovery)}); e != nil {
							t.Fatal(e)
						}
					}
				} else {
					r.lan.publish(port, answer)
					r.lan.publish(port, answer)
				}
			} else {
				// Start the game after the client. Discovery and game port
				// may be identical, and the responder may lack capture.
				gameEndpoint := r.lan.destination
				if c.LanMode == "bedrock" {
					gameEndpoint = netip.AddrPortFrom(gameEndpoint.Addr(), c.Port)
				}
				game, err = net.ListenUDP("udp4", net.UDPAddrFromAddrPort(gameEndpoint))
				if err != nil {
					t.Fatal(err)
				}
				defer game.Close()
				client, err = net.ListenUDP("udp4", nil)
				if err != nil {
					t.Fatal(err)
				}
				defer client.Close()
				clientPort := client.LocalAddr().(*net.UDPAddr).AddrPort().Port()
				if runtime.GOOS == "windows" {
					s := l.lan.capture[0].LocalAddr().(*net.UDPAddr)
					if _, err = client.WriteToUDP(query, s); err != nil {
						t.Fatal(err)
					}
					time.Sleep(100 * time.Millisecond)
					if l.lan.sent.Load() != 0 {
						t.Fatal("relayed a unicast to the LAN port")
					}
					target := "255.255.255.255"
					if c.LanGroup != "" {
						target = c.LanGroup
					}
					if _, err = client.WriteToUDP(query, &net.UDPAddr{IP: net.ParseIP(target), Port: int(discovery)}); err != nil {
						t.Fatal(err)
					}
				} else {
					l.lan.publish(clientPort, query)
				}
				buf := make([]byte, 2000)
				game.SetReadDeadline(time.Now().Add(3 * time.Second))
				n, from, err := game.ReadFromUDP(buf)
				if err != nil || !bytes.Equal(buf[:n], query) {
					t.Fatalf("query %v %v %v", err, l.lan.status(), r.lan.status())
				}
				if mode == "rusted" {
					if from.Port != int(discovery) || !from.IP.Equal(net.IPv4(127, 0, 0, 12)) {
						t.Fatal("wrong game-side query origin", from)
					}
					// The client expects the pong at the discovery port,
					// not at the ephemeral port used to send the ping.
					client.Close()
					client, err = net.ListenUDP("udp4", net.UDPAddrFromAddrPort(l.lan.destination))
					if err != nil {
						t.Fatal(err)
					}
					defer client.Close()
				}
				if _, err = game.WriteToUDP(answer, from); err != nil {
					t.Fatal(err)
				}
			}
			buf := make([]byte, 2000)
			client.SetReadDeadline(time.Now().Add(3 * time.Second))
			n, from, err := client.ReadFromUDPAddrPort(buf)
			if err != nil || !bytes.Equal(buf[:n], expected) || from != dst {
				t.Fatalf("discovery reply %s got %s %q %v", dst, from, buf[:n], err)
			}
			// A packet sent to the address actually advertised to the game
			// must reach that same slot's game listener.
			remote := netip.AddrPortFrom(r.lan.destination.Addr(), c.Port)
			if strings.Contains(c.Protocol, "TCP") {
				server, e := net.Listen("tcp4", remote.String())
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
					io.WriteString(conn, "world 3")
				}()
				stream, e := net.DialTimeout("tcp4", from.String(), 2*time.Second)
				if e != nil {
					t.Fatal(e)
				}
				defer stream.Close()
				stream.SetReadDeadline(time.Now().Add(3 * time.Second))
				if _, e = io.ReadFull(stream, buf[:7]); e != nil || string(buf[:7]) != "world 3" {
					t.Fatal("TCP join", e)
				}
			} else {
				// The ping responder still owns the game socket, re-use it.
				if _, err = client.WriteToUDPAddrPort([]byte("join"), from); err != nil {
					t.Fatal(err)
				}
				n, _, err = game.ReadFromUDP(buf)
				if err != nil || string(buf[:n]) != "join" {
					t.Fatal("UDP join", err)
				}
			}
			for start := time.Now(); !strings.Contains(l.discoveryStatus(), "1 台回应") && time.Since(start) < time.Second; {
				time.Sleep(5 * time.Millisecond)
			}
			if l.lan.announce && r.lan.sent.Load() != 1 {
				t.Fatal("duplicate announcement")
			}
			if strings.Contains(r.discoveryStatus(), "重建房间") {
				t.Fatal("correct port did not clear hint")
			}
			if !strings.Contains(l.discoveryStatus(), "1 台回应") {
				t.Fatal(l.discoveryStatus())
			}
			t.Logf("discovered and joined %s, %s", from, l.discoveryStatus())
		})
	}
}

func TestLANPendingAndReplay(t *testing.T) {
	// Exercise the alternate control port, using only loopback for gameplay.
	c := config{Mesh: true, Room: 42, Protocol: "TCP", Port: 39771, LanMode: "query", LanPort: testPort(t)}
	pair := lanPair(t, c)
	l, r := pair[0].lan, pair[1].lan
	client, err := net.ListenUDP("udp4", &net.UDPAddr{IP: l.destination.Addr().AsSlice()})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	to := client.LocalAddr().(*net.UDPAddr).AddrPort()
	l.mu.Lock()
	l.pending[11] = pendingQuery{to, time.Now().Add(-time.Second)}
	l.pending[12] = pendingQuery{to, time.Now().Add(2 * time.Second)}
	l.mu.Unlock()
	send := func(kind byte, id uint32, body string) {
		t.Helper()
		_, err := r.channel.WriteTo(lanFrame(kind, id, []byte(body)), l.channel.LocalAddr())
		if err != nil {
			t.Fatal(err)
		}
	}
	send(lanAnnounce, 12, "wrong mode")
	send(lanReply, 10, "unsolicited")
	send(lanReply, 11, "expired")
	send(lanReply, 12, "valid reply")
	send(lanReply, 12, "duplicate")
	buf := make([]byte, 100)
	client.SetReadDeadline(time.Now().Add(2 * time.Second))
	n, addr, err := client.ReadFromUDPAddrPort(buf)
	if err != nil || addr != l.peers[0].local || string(buf[:n]) != "valid reply" {
		t.Fatalf("first reply %s %q %v", addr, buf[:n], err)
	}
	client.SetReadDeadline(time.Now().Add(150 * time.Millisecond))
	if _, _, err = client.ReadFromUDPAddrPort(buf); err == nil {
		t.Fatal("accepted invalid or duplicate reply")
	}
}
