package main

import (
	"bytes"
	"crypto/rand"
	"encoding/binary"
	"fmt"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"golang.org/x/net/ipv4"
	"golang.org/x/time/rate"
)

const (
	lanQuery    = 1
	lanReply    = 2
	lanAnnounce = 3
	lanMax      = 1200
	lanHeader   = 9
	lanTimeout  = 2500 * time.Millisecond
)

func (c config) hasLAN() bool {
	return c.Mesh && c.LanMode != "" && c.LanMode != "off" && c.LanMode != "arc"
}
func (c config) validLAN() bool {
	switch c.LanMode {
	case "", "off", "arc":
		return true
	case "announce", "query":
	case "rusted":
		if c.LanGroup != "" || c.LanPort != 5005 {
			return false
		}
	case "terraria":
		if c.LanGroup != "" || c.LanPort != 8888 || !strings.Contains(c.Protocol, "TCP") {
			return false
		}
	case "java":
		if c.LanGroup != "224.0.2.60" || c.LanPort != 4445 || !strings.Contains(c.Protocol, "TCP") {
			return false
		}
	case "bedrock":
		if (c.LanPort != 19132 && c.LanPort != c.Port) || c.LanGroup != "" || !strings.Contains(c.Protocol, "UDP") {
			return false
		}
	default:
		return false
	}
	if !c.Mesh || c.LanPort < 1024 {
		return false
	}
	switch c.LanPort {
	case 1900, 5353, 5355, 3702, 17500:
		return false
	}
	if c.LanGroup == "" {
		return true
	}
	g, err := netip.ParseAddr(c.LanGroup)
	return err == nil && g.Is4() && g.IsMulticast() && !g.IsLinkLocalMulticast()
}
func (c config) channelPort() uint16 {
	if c.Port == 39771 {
		return 39772
	}
	return 39771
}

type pendingQuery struct {
	to    netip.AddrPort
	until time.Time
}
type roomLAN struct {
	*bridge
	destination     netip.AddrPort
	channel         net.PacketConn
	capture         []*net.UDPConn
	label           string
	javaDetected    uint16
	javaUntil       time.Time
	peersBySlot     [10]*bridge
	announce        bool
	sent, delivered atomic.Uint64
	recent          [10]atomic.Int64
	limiter         [10]*rate.Limiter

	// Multiple physical NICs may receive the same packet. Never reflect
	// unicast or loopback back into the room. Pending IDs are local only.
	mu           sync.Mutex
	closed       bool
	next         uint32
	seen         map[string]time.Time
	pending      map[uint32]pendingQuery
	probes       map[*net.UDPConn]bool
	rustedFlight [10]bool
}

func (b *bridge) startLAN(destination netip.AddrPort) {
	l := &roomLAN{
		bridge: b, destination: destination,
		announce: b.LanMode == "java" || b.LanMode == "announce" || b.LanMode == "terraria",
		seen:     map[string]time.Time{}, pending: map[uint32]pendingQuery{},
		probes: map[*net.UDPConn]bool{},
	}
	b.lan = l
	if !b.validLAN() || !destination.Addr().IsLoopback() {
		return
	}
	var seed [4]byte
	rand.Read(seed[:])
	l.next = binary.BigEndian.Uint32(seed[:])
	for i := range l.limiter {
		l.limiter[i] = rate.NewLimiter(8, 12)
	}
	for _, p := range b.peers {
		l.peersBySlot[p.remote.Addr().As4()[3]] = p
	}
	self := netip.AddrFrom4([4]byte{10, 77, byte(b.Room), byte(b.Slot)})
	pc, e := b.network.ListenUDPAddrPort(netip.AddrPortFrom(self, b.channelPort()))
	if e != nil {
		return
	}
	l.channel = pc
	l.update(false, false)
	// Even if an exclusive game socket prevents capture, the other end
	// can still discover this host and use the normal game tunnel.
	go l.receive()
}

func (l *roomLAN) close() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.closed = true
	if l.channel != nil {
		l.channel.Close()
	}
	l.stopCapture()
	for s := range l.probes {
		s.Close()
	}
}

func (l *roomLAN) status() string {
	if l.channel == nil {
		return "搜房通道不可用，请按地址加入"
	}
	l.mu.Lock()
	label := l.label
	if l.javaDetected != 0 && time.Now().Before(l.javaUntil) {
		label = fmt.Sprintf("检测到本机 Java 版端口 %d，与房间端口 %d 不同，请用 %d 重建房间", l.javaDetected, l.Port, l.javaDetected)
	}
	l.mu.Unlock()
	count := 0
	now := time.Now().Unix()
	for i := range l.recent {
		if l.recent[i].Load() > now {
			count++
		}
	}
	return fmt.Sprintf("%s · 转发 %d · 返回游戏 %d · 近 20 秒 %d 台回应", label, l.sent.Load(), l.delivered.Load(), count)
}

func (l *roomLAN) samePort() bool {
	return l.Port == l.LanPort && strings.Contains(l.Protocol, "UDP") && l.LanMode != "java" && l.LanMode != "terraria"
}

// Collect same-port queries when any peer has a game listening. The responder
// remains available even when the game owns an exclusive socket.
func (l *roomLAN) update(localGame, peerHosting bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.channel == nil || l.closed {
		return
	}
	if l.samePort() && (l.announce && !localGame || !l.announce && !peerHosting) {
		l.stopCapture()
		l.label = "自动搜房 · 等待游戏开服"
		return
	}
	if len(l.capture) > 0 {
		return
	}
	l.captureLAN()
	if len(l.capture) == 0 {
		l.label = "本机搜房监听不可用，可尝试按地址加入"
		if localGame && !l.announce {
			l.label = "本机游戏使用该端口，可应答队友搜房"
		}
		return
	}
	l.label = "局域网搜房已开启"
}

func (l *roomLAN) stopCapture() {
	for _, s := range l.capture {
		s.Close()
	}
	l.capture = nil
	l.label = "已释放搜房端口"
}

// Bind specific physical interface addresses instead of INADDR_ANY. This
// leaves loopback and ordinary wildcard game sockets usable on Windows.
// Never force reuse of an exclusive game socket.
func (l *roomLAN) captureLAN() {
	group, _ := netip.ParseAddr(l.LanGroup)
	ifs, _ := net.Interfaces()
	for _, nic := range ifs {
		if nic.Flags&net.FlagUp == 0 || nic.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := nic.Addrs()
		for _, addr := range addrs {
			ipnet, ok := addr.(*net.IPNet)
			if !ok || ipnet.IP.To4() == nil || len(ipnet.Mask) != 4 {
				continue
			}
			ip := [4]byte(ipnet.IP.To4())
			broadcast := ip
			for i := range broadcast {
				broadcast[i] |= ^ipnet.Mask[i]
			}
			s, err := net.ListenUDP("udp4", &net.UDPAddr{IP: ipnet.IP, Port: int(l.destination.Port())})
			if err != nil {
				continue
			}
			if enablePacketInfo(s) != nil || group.IsValid() && ipv4.NewPacketConn(s).JoinGroup(&nic, &net.UDPAddr{IP: group.AsSlice()}) != nil {
				s.Close()
				continue
			}
			l.capture = append(l.capture, s)
			go l.capturePackets(s, netip.AddrFrom4(ip), netip.AddrFrom4(broadcast), group)
		}
	}
}
func (l *roomLAN) capturePackets(s *net.UDPConn, local, broadcast, group netip.Addr) {
	defer func() {
		s.Close()
		l.mu.Lock()
		defer l.mu.Unlock()
		for i, listener := range l.capture {
			if listener == s {
				l.capture = append(l.capture[:i], l.capture[i+1:]...)
				if len(l.capture) == 0 {
					l.stopCapture()
					l.label = "本机搜房监听中断，可按地址加入"
				}
				break
			}
		}
	}()
	var data [65535]byte
	for {
		n, from, dst, err := readDiscovery(s, data[:])
		if err != nil {
			return
		}
		if from.Addr() != local || from.Port() < 1024 || n < 1 || n > lanMax || !dst.IsValid() {
			continue
		}
		if group.IsValid() {
			if dst != group {
				continue
			}
		} else if dst != netip.AddrFrom4([4]byte{255, 255, 255, 255}) && (dst != broadcast || dst == local) {
			continue
		}
		l.publish(from.Port(), data[:n])
	}
}

func lanFrame(kind byte, seq uint32, data []byte) []byte {
	out := make([]byte, lanHeader+len(data))
	copy(out, "ALD1")
	out[4] = kind
	binary.BigEndian.PutUint32(out[5:], seq)
	copy(out[9:], data)
	return out
}

func (l *roomLAN) publish(port uint16, data []byte) {
	if !l.limiter[0].Allow() || len(data) < 1 || len(data) > lanMax {
		return
	}
	switch l.LanMode {
	case "rusted":
		if !validRusted(data, 0) {
			return
		}
		// Rusted Warfare receives the pong at its fixed discovery port
		// even if the game broadcast its ping from an ephemeral socket.
		port = l.destination.Port()
	case "terraria":
		if !validTerraria(data, l.Port) {
			return
		}
		// Different NICs use different source ports for the same one-second
		// beacon. Deduplicate the content, retaining the next heartbeat.
		port = 0
	case "bedrock":
		if !bedrockQuery(data) {
			return
		}
	case "java":
		detected := javaPort(data)
		if detected == 0 {
			return
		}
		l.mu.Lock()
		if detected != l.Port {
			l.javaDetected = detected
			l.javaUntil = time.Now().Add(10 * time.Second)
		} else {
			l.javaDetected = 0
		}
		l.mu.Unlock()
		if detected != l.Port {
			return
		}
	}
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed {
		return
	}
	key := string(binary.BigEndian.AppendUint16(nil, port)) + string(data)
	for k, end := range l.seen {
		if !now.Before(end) {
			delete(l.seen, k)
		}
	}
	if _, ok := l.seen[key]; ok {
		return
	}
	l.seen[key] = now.Add(250 * time.Millisecond)
	l.next++
	kind := byte(lanAnnounce)
	if !l.announce {
		kind = lanQuery
		for k, p := range l.pending {
			if !now.Before(p.until) {
				delete(l.pending, k)
			}
		}
		l.pending[l.next] = pendingQuery{netip.AddrPortFrom(l.destination.Addr(), port), now.Add(lanTimeout)}
	}
	buf := lanFrame(kind, l.next, data)
	for _, p := range l.peers {
		addr := netip.AddrPortFrom(p.remote.Addr(), l.channelPort())
		l.channel.WriteTo(buf, net.UDPAddrFromAddrPort(addr))
	}
	l.sent.Add(1)
}

func (l *roomLAN) receive() {
	var data [lanHeader + lanMax + 1]byte
	seen := map[uint64]time.Time{}
	for {
		n, from, err := l.channel.ReadFrom(data[:])
		if err != nil {
			return
		}
		if n <= lanHeader || n > lanHeader+lanMax || string(data[:4]) != "ALD1" {
			continue
		}
		ip, err := netip.ParseAddrPort(from.String())
		if err != nil || !ip.Addr().Is4() || ip.Port() != l.channelPort() {
			continue
		}
		slot := ip.Addr().As4()[3]
		if slot < 2 || slot > 9 || slot == byte(l.Slot) {
			continue
		}
		p := l.peersBySlot[slot]
		if p == nil || p.remote.Addr() != ip.Addr() || !l.limiter[slot].Allow() {
			continue
		}
		kind := data[4]
		if kind < lanQuery || kind > lanAnnounce || (kind == lanAnnounce) != l.announce {
			continue
		}
		seq := binary.BigEndian.Uint32(data[5:])
		key := uint64(slot)<<40 | uint64(kind)<<32 | uint64(seq)
		now := time.Now()
		for id, end := range seen {
			if !now.Before(end) {
				delete(seen, id)
			}
		}
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = now.Add(lanTimeout)
		payload := data[lanHeader:n]
		if kind == lanQuery {
			if l.LanMode == "rusted" && !validRusted(payload, 0) || l.LanMode == "bedrock" && !bedrockQuery(payload) {
				continue
			}
			l.askGame(from, slot, seq, payload)
			continue
		}
		to := l.destination
		if kind == lanReply {
			l.mu.Lock()
			q := l.pending[seq]
			l.mu.Unlock()
			if !now.Before(q.until) {
				continue
			}
			to = q.to
		}
		switch l.LanMode {
		case "rusted":
			if !validRusted(payload, l.Port) {
				continue
			}
			binary.BigEndian.PutUint32(payload[len(payload)-4:], uint32(p.local.Port()))
		case "terraria":
			if !validTerraria(payload, l.Port) {
				continue
			}
			// This slice belongs to our inbound frame, never a game socket.
			binary.LittleEndian.PutUint32(payload[4:8], uint32(p.local.Port()))
		case "java":
			payload = javaAnnouncement(payload, l.Port, p.local.Port())
		case "bedrock":
			payload = bedrockReply(payload, p.local.Port())
		}
		if len(payload) == 0 {
			continue
		}
		sender := p.game
		if sender == nil {
			sender = p.replyOnly
		}
		if _, err = sender.WriteTo(payload, net.UDPAddrFromAddrPort(to)); err == nil {
			l.delivered.Add(1)
			l.recent[slot].Store(now.Unix() + 20)
		}
	}
}

// Terraria's BinaryWriter serializes strings with a 7-bit byte count.
// A valid count has at most two bytes here because our payload is <=1200.
func validTerraria(data []byte, port uint16) bool {
	if len(data) < 19 || len(data) > lanMax || port == 0 || binary.LittleEndian.Uint32(data) != 1010 || binary.LittleEndian.Uint32(data[4:]) != uint32(port) {
		return false
	}
	tail := data[8:]
	for i := 0; i < 2; i++ {
		n, k := binary.Uvarint(tail)
		if k < 1 || k > 2 || k == 2 && n < 128 || i == 0 && n == 0 || n > uint64(len(tail)-k) {
			return false
		}
		end := k + int(n)
		if !utf8.Valid(tail[k:end]) {
			return false
		}
		tail = tail[end:]
	}
	if len(tail) < 9 || len(tail) > 11 || binary.LittleEndian.Uint16(tail) == 0 || tail[2] > 1 ||
		binary.LittleEndian.Uint32(tail[3:]) > 3 || tail[7] == 0 || tail[8] > tail[7] {
		return false
	}
	for _, flag := range tail[9:] {
		if flag > 1 {
			return false
		}
	}
	return true
}

// DataOutputStream.writeUTF uses a two-byte length for these ASCII tags.
// Port zero selects a ping. Accept a pong only for the selected game.
func validRusted(data []byte, port uint16) bool {
	const name = "com.corrodinggames.rts"
	const header = 2 + len(name)
	const pingSize = header + 8 + 2 + 4
	if len(data) < pingSize || int(binary.BigEndian.Uint16(data)) != len(name) || string(data[2:header]) != name ||
		int32(binary.BigEndian.Uint32(data[header:])) <= 0 || binary.BigEndian.Uint32(data[header+4:]) != 0 ||
		binary.BigEndian.Uint16(data[header+8:]) != 4 {
		return false
	}
	if port == 0 {
		return len(data) == pingSize && string(data[header+10:]) == "ping"
	}
	return len(data) == pingSize+4 && string(data[header+10:pingSize]) == "pong" && binary.BigEndian.Uint32(data[pingSize:]) == uint32(port)
}

// A fresh connected socket accepts replies only from the agreed game
// discovery port. No address, port, or local destination comes from a frame.
func (l *roomLAN) askGame(from net.Addr, slot byte, seq uint32, payload []byte) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed || len(l.probes) >= 32 || l.rustedFlight[slot] {
		return
	}
	target := l.destination
	var source *net.UDPAddr
	switch l.LanMode {
	case "bedrock":
		// The LAN list pings 19132 even when a world runs on a custom port.
		target = netip.AddrPortFrom(target.Addr(), l.Port)
	case "rusted":
		// One local alias per requester keeps fixed-port replies separate
		// without binding 0.0.0.0 or the game's 127.0.0.1 receiver.
		source = &net.UDPAddr{IP: net.IPv4(127, 0, 0, 10+slot), Port: int(target.Port())}
	}
	c, err := net.DialUDP("udp4", source, net.UDPAddrFromAddrPort(target))
	if err != nil {
		return
	}
	c.SetDeadline(time.Now().Add(lanTimeout))
	if _, err = c.Write(payload); err != nil {
		c.Close()
		return
	}
	l.probes[c] = true
	l.rustedFlight[slot] = l.LanMode == "rusted"
	go func() {
		defer func() {
			c.Close()
			l.mu.Lock()
			delete(l.probes, c)
			l.rustedFlight[slot] = false
			l.mu.Unlock()
		}()
		var buf [lanMax + 1]byte
		if n, err := c.Read(buf[:]); err == nil && n > 0 && n <= lanMax && (l.LanMode != "rusted" || validRusted(buf[:n], l.Port)) {
			l.channel.WriteTo(lanFrame(lanReply, seq, buf[:n]), from)
		}
	}()
}

func javaPort(data []byte) uint16 {
	if !bytes.HasPrefix(data, []byte("[MOTD]")) || !bytes.HasSuffix(data, []byte("[/AD]")) ||
		!utf8.Valid(data) || bytes.Count(data, []byte("[AD]")) != 1 {
		return 0
	}
	_, tail, ok := bytes.Cut(data, []byte("[/MOTD][AD]"))
	if !ok || len(tail) < 6 || len(tail) > 10 {
		return 0
	}
	s := string(tail[:len(tail)-5])
	port, err := strconv.ParseUint(s, 10, 16)
	if err != nil || strconv.Itoa(int(port)) != s {
		return 0
	}
	return uint16(port)
}
func javaAnnouncement(data []byte, game, local uint16) []byte {
	if game == 0 || javaPort(data) != game {
		return nil
	}
	end := bytes.LastIndex(data, []byte("[AD]")) + 4
	return append(bytes.Clone(data[:end]), strconv.Itoa(int(local))+"[/AD]"...)
}

var rakMagic = []byte{0, 255, 255, 0, 254, 254, 254, 254, 253, 253, 253, 253, 18, 52, 86, 120}

func bedrockQuery(data []byte) bool {
	return len(data) >= 25 && (data[0] == 1 || data[0] == 2) && bytes.Equal(data[9:25], rakMagic)
}
func bedrockReply(data []byte, local uint16) []byte {
	if len(data) < 35 || data[0] != 0x1c || !bytes.Equal(data[17:33], rakMagic) || int(binary.BigEndian.Uint16(data[33:])) != len(data)-35 {
		return nil
	}
	fields := bytes.Split(data[35:], []byte(";"))
	if len(fields) == 0 || string(fields[0]) != "MCPE" {
		return nil
	}
	if len(fields) < 11 {
		return data
	}
	fields[10] = []byte(strconv.Itoa(int(local)))
	result := append(bytes.Clone(data[:35]), bytes.Join(fields, []byte(";"))...)
	binary.BigEndian.PutUint16(result[33:], uint16(len(result)-35))
	return result
}
