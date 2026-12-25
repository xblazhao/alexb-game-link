package main

import (
	"encoding/binary"
	"fmt"
	"golang.org/x/net/ipv4"
	"net"
	"strings"
	"time"
)

func (b *bridge) discoveryStatus() string {
	if b.lan != nil {
		return b.lan.status()
	}
	if b.Slot == 2 && !b.Mesh || !strings.Contains(b.Protocol, "UDP") {
		return ""
	}
	label := "UDP 转发"
	if b.Mindustry {
		label = "局域网搜房"
		if !b.groupJoined.Load() {
			label = "组播不可用，请使用显示的连接地址"
		}
	}

	req, res := b.requests.Load(), b.replies.Load()
	for _, p := range b.peers {
		req += p.requests.Load()
		res += p.replies.Load()
	}
	return fmt.Sprintf("%s · 收到请求 %d · 返回游戏 %d", label, req, res)
}
func isArcQuery(p []byte) bool { return len(p) == 2 && p[0] == 254 && p[1] == 1 }

// Isolate Arc requests from the game's other UDP traffic. A separate socket
// ensures that only a response to this query contributes to the counter.
func (b *bridge) forwardSearch(game net.PacketConn, to net.Addr, query []byte) {
	if b.searches.Add(1) > 32 {
		b.searches.Add(-1)
		return
	}
	target, e := b.dial("udp", to)
	if e != nil {
		b.searches.Add(-1)
		return
	}
	target.SetDeadline(time.Now().Add(2500 * time.Millisecond))
	if _, err := target.Write(query); err != nil {
		target.Close()
		b.searches.Add(-1)
		return
	}
	go func() {
		defer b.searches.Add(-1)
		defer target.Close()
		buf := make([]byte, 1400)
		if n, e := target.Read(buf); e == nil && n > 0 {
			rewriteArcPort(buf[:n], b.local.Port())
			if _, err := game.WriteTo(buf[:n], to); err == nil {
				b.replies.Add(1)
			}
		}
	}()
}

func ownAddress(ip net.IP) bool {
	if ip.IsLoopback() {
		return true
	}
	list, _ := net.InterfaceAddrs()
	for _, a := range list {
		if v, ok := a.(*net.IPNet); ok && v.IP.Equal(ip) {
			return true
		}
	}
	return false
}

// Mindustry sends a second discovery request to the Arc multicast group.
// Convert only the discovery datagram to a unicast query on this room's
// game port. A real response is required before the room appears.
func (b *bridge) discoverArc(game net.PacketConn) {
	listener := b.multicast.Load()
	if listener == nil {
		var e error
		listener, e = net.ListenUDP("udp4", &net.UDPAddr{Port: 20151})
		if e != nil {
			return
		}
		b.multicast.Store(listener)
	}
	defer listener.Close()
	defer b.groupJoined.Store(false)
	group := &net.UDPAddr{IP: net.IPv4(227, 2, 7, 7)}
	p := ipv4.NewPacketConn(listener)
	ifs, _ := net.Interfaces()
	for _, nic := range ifs {
		if nic.Flags&net.FlagUp != 0 && nic.Flags&net.FlagMulticast != 0 {
			if p.JoinGroup(&nic, group) == nil {
				b.groupJoined.Store(true)
			}
		}
	}
	data := make([]byte, 64)
	for {
		n, src, e := listener.ReadFromUDP(data)
		if e != nil {
			return
		}
		if !isArcQuery(data[:n]) || src.Port == int(b.local.Port()) || !ownAddress(src.IP) {
			continue
		}
		to := &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: src.Port}
		// Count the query once, regardless of how many peers it is sent to.
		b.requests.Add(1)
		if b.Mesh {
			for _, p := range b.peers {
				p.forwardSearch(p.game, to, data[:n])
			}
		} else {
			b.forwardSearch(game, to, data[:n])
		}
	}
}

// Mindustry server info has five length-prefixed strings and a signed 16-bit port.
// Change only the local copy of the discovery reply, not gameplay datagrams.
func rewriteArcPort(p []byte, port uint16) bool {
	off := 0
	for _, skip := range []int{0, 0, 12, 5, 0} {
		off += skip
		if off >= len(p) {
			return false
		}
		off += 1 + int(p[off])
	}
	if off+2 > len(p) {
		return false
	}
	binary.BigEndian.PutUint16(p[off:], port)
	return true
}
