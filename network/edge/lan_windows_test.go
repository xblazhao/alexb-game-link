package main

import (
	"bytes"
	"context"
	"fmt"
	"net"
	"net/netip"
	"os"
	"syscall"
	"testing"
	"time"

	"golang.org/x/net/ipv4"
	"golang.org/x/time/rate"
)

func sharedGameUDP(t *testing.T, port uint16) *net.UDPConn {
	t.Helper()
	cfg := net.ListenConfig{Control: func(_, _ string, c syscall.RawConn) error {
		var sockErr error
		if err := c.Control(func(fd uintptr) {
			sockErr = syscall.SetsockoptInt(syscall.Handle(fd), syscall.SOL_SOCKET, syscall.SO_REUSEADDR, 1)
		}); err != nil {
			return err
		}
		return sockErr
	}}
	game, e := cfg.ListenPacket(context.Background(), "udp4", fmt.Sprintf("0.0.0.0:%d", port))
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { game.Close() })
	return game.(*net.UDPConn)
}

func TestTerrariaWindowsSharedListener(t *testing.T) {
	// Match Terraria's wildcard SO_REUSEADDR listener using an isolated
	// port. Test both startup orders and both Windows loopback aliases.
	for _, order := range []string{"game-first", "agent-first"} {
		t.Run(order, func(t *testing.T) {
			port := testPort(t)
			l := &roomLAN{bridge: &bridge{config: config{LanMode: "terraria", LanPort: 8888}}, destination: netip.AddrPortFrom(netip.MustParseAddr("127.0.0.1"), port)}
			l.limiter[0] = rate.NewLimiter(0, 0) // isolated binding check only
			defer l.close()
			capture := func() {
				l.mu.Lock()
				defer l.mu.Unlock()
				l.captureLAN()
				if len(l.capture) == 0 {
					t.Fatal("capture unavailable")
				}
			}
			if order == "agent-first" {
				capture()
			}
			game := sharedGameUDP(t, port)
			if order == "game-first" {
				capture()
			}
			for _, alias := range []string{"127.0.0.1", "127.0.0.3"} {
				peer, e := net.ListenUDP("udp4", &net.UDPAddr{IP: net.ParseIP(alias)})
				if e != nil {
					t.Fatal(e)
				}
				defer peer.Close()
				packet := terrariaPacket(peer.LocalAddr().(*net.UDPAddr).AddrPort().Port(), "World", "")
				if _, e = peer.WriteToUDP(packet, net.UDPAddrFromAddrPort(l.destination)); e != nil {
					t.Fatal(e)
				}
				var buf [512]byte
				game.SetReadDeadline(time.Now().Add(time.Second))
				n, src, e := game.ReadFrom(buf[:])
				if e != nil || src.String() != peer.LocalAddr().String() || !bytes.Equal(buf[:n], packet) {
					t.Fatal("not delivered", src, e)
				}
			}
		})
	}
}

func TestWindowsJavaSharedMulticast(t *testing.T) {
	group := net.ParseIP("224.0.2.60")
	for _, order := range []string{"game-first", "agent-first"} {
		t.Run(order, func(t *testing.T) {
			port := testPort(t)
			l := &roomLAN{bridge: &bridge{config: config{LanMode: "java", LanGroup: group.String(), LanPort: 4445, Port: 25565}}, destination: netip.AddrPortFrom(netip.MustParseAddr("127.0.0.1"), port)}
			l.limiter[0] = rate.NewLimiter(8, 12)
			defer l.close()
			capture := func() {
				l.mu.Lock()
				defer l.mu.Unlock()
				l.captureLAN()
				if len(l.capture) == 0 {
					t.Fatal("no multicast interface")
				}
			}
			if order == "agent-first" {
				capture()
			}
			game := sharedGameUDP(t, port)
			target := &net.UDPAddr{IP: group, Port: int(port)}
			if err := ipv4.NewPacketConn(game).JoinGroup(nil, target); err != nil {
				t.Fatal(err)
			}
			if order == "game-first" {
				capture()
			}
			peer, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 3)})
			if err != nil {
				t.Fatal(err)
			}
			defer peer.Close()
			// The game receives a unicast announcement from the peer alias.
			packet := []byte("[MOTD]Shared[/MOTD][AD]22223[/AD]")
			if _, err = peer.WriteToUDP(packet, net.UDPAddrFromAddrPort(l.destination)); err != nil {
				t.Fatal(err)
			}
			game.SetReadDeadline(time.Now().Add(time.Second))
			var data [512]byte
			n, from, err := game.ReadFromUDP(data[:])
			if err != nil || !bytes.Equal(data[:n], packet) || from.String() != peer.LocalAddr().String() {
				t.Fatal("unicast lost", from, err)
			}
			// The game and agent both see a multicast announcing a different
			// port. A warning is emitted but nothing is sent to the room.
			sender, err := net.ListenUDP("udp4", nil)
			if err != nil {
				t.Fatal(err)
			}
			defer sender.Close()
			if _, err = sender.WriteToUDP(packet, target); err != nil {
				t.Fatal(err)
			}
			n, _, err = game.ReadFromUDP(data[:])
			if err != nil || !bytes.Equal(data[:n], packet) {
				t.Fatal("game missed multicast", err)
			}
			for start := time.Now(); ; time.Sleep(10 * time.Millisecond) {
				l.mu.Lock()
				detected := l.javaDetected
				l.mu.Unlock()
				if detected == 22223 {
					break
				}
				if time.Since(start) > time.Second {
					t.Fatal("platform missed multicast")
				}
			}
		})
	}
}

func TestWindowsRustedFixedResponse(t *testing.T) {
	// The game has one wildcard UDP listener. Ensure a fixed-port
	// reply is visible only to the exact per-peer loopback socket.
	port := testPort(t)
	game := sharedGameUDP(t, port)
	target := &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: int(port)}
	for _, slot := range []byte{2, 3, 9} {
		addr := &net.UDPAddr{IP: net.IPv4(127, 0, 0, 10+slot), Port: int(port)}
		sender, err := net.DialUDP("udp4", addr, target)
		if err != nil {
			t.Fatal(err)
		}
		defer sender.Close()
		sender.SetDeadline(time.Now().Add(time.Second))
		game.SetDeadline(time.Now().Add(time.Second))
		if _, err = sender.Write(rustedPacket(0)); err != nil {
			t.Fatal(err)
		}
		var buf [512]byte
		n, from, err := game.ReadFromUDP(buf[:])
		if err != nil || !validRusted(buf[:n], 0) || from.String() != addr.String() {
			t.Fatal("missing ping", from, err)
		}
		if _, err = game.WriteToUDP(rustedPacket(5123), &net.UDPAddr{IP: from.IP, Port: int(port)}); err != nil {
			t.Fatal(err)
		}
		n, err = sender.Read(buf[:])
		if err != nil || !validRusted(buf[:n], 5123) {
			t.Fatal("missing pong", slot, err)
		}
	}
}

func TestWindowsListenerReport(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "0.0.0.0", "127.0.2.9"} {
		tcp, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.ParseIP(ip)})
		if err != nil {
			t.Fatal(err)
		}
		port := tcp.Addr().(*net.TCPAddr).AddrPort().Port()
		udp, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.ParseIP(ip), Port: int(port)})
		if err != nil {
			tcp.Close()
			t.Fatal(err)
		}
		for _, proto := range []bool{true, false} {
			if boundGamePort(proto, port, 0) != (ip != "127.0.2.9") || boundGamePort(proto, port, uint32(os.Getpid())) {
				t.Fatalf("listener %v at %s:%d", proto, ip, port)
			}
		}
		tcp.Close()
		udp.Close()
		if boundGamePort(true, port, 0) || boundGamePort(false, port, 0) {
			t.Fatal("stale binding")
		}
	}
}
