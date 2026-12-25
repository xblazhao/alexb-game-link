// Windows companion. The app speaks JSON over inherited pipes; no local control port.
// No registry changes, machine-wide routes, DNS changes or elevated privileges.
package main

import (
	"bufio"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
	"io"
	"net"
	"net/netip"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type config struct {
	Mesh                     bool
	Mindustry                bool
	LanMode, LanGroup        string
	LanPort                  uint16
	Room, Slot               int
	Port                     uint16
	WGPort                   uint16 `json:"wgPort"`
	WGHost                   string `json:"wgHost"`
	Site                     string `json:"site"`
	Protocol, Server, Ticket string
}

func (c config) wireGuardEndpoint() (string, error) {
	if c.WGHost == "" || c.WGPort == 0 {
		return "", fmt.Errorf("missing WireGuard endpoint")
	}
	return net.JoinHostPort(c.WGHost, strconv.Itoa(int(c.WGPort))), nil
}

func (b *bridge) siteURL(path string) string {
	base := strings.TrimRight(b.Site, "/")
	if base == "" {
		base = "https://selfhost.example.invalid:8989"
	}
	return base + path
}

func (c config) allowed() bool {
	key, err := hex.DecodeString(c.Server)
	return err == nil && len(key) == 32 && c.Room >= 1 && c.Room <= 254 && c.Slot >= 2 && c.Slot <= 9 && c.Port > 0 && (c.Protocol == "TCP" || c.Protocol == "UDP" || c.Protocol == "TCP+UDP") && c.validLAN()
}

func (c config) validPublicEndpoint() bool {
	u, err := url.Parse(c.Site)
	return err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Hostname() != "" && u.User == nil && u.RawQuery == "" && u.Fragment == "" && (u.Path == "" || u.Path == "/") && c.WGHost != "" && c.WGPort > 0
}

type bridge struct {
	config
	peers             []*bridge
	lan               *roomLAN
	replyOnly         *net.UDPConn
	tcp               net.Listener
	game              net.PacketConn
	requests, replies atomic.Uint64
	groupJoined       atomic.Bool
	multicast         atomic.Pointer[net.UDPConn]
	searches          atomic.Int32
	recovering        atomic.Bool
	network           *netstack.Net
	local, remote     netip.AddrPort
}

func (b *bridge) start(endpoint string, private *ecdh.PrivateKey) (*device.Device, error) {
	if !b.allowed() {
		return nil, fmt.Errorf("房间网络参数无效")
	}
	ip := netip.AddrFrom4([4]byte{10, 77, byte(b.Room), byte(b.Slot)})
	t, n, err := netstack.CreateNetTUN([]netip.Addr{ip}, nil, 1380)
	if err != nil {
		return nil, err
	}
	b.network = n
	d := device.NewDevice(t, conn.NewDefaultBind(), device.NewLogger(device.LogLevelSilent, ""))
	allowed := fmt.Sprintf("10.77.%d.2/32", b.Room)
	if b.Slot == 2 || b.Mesh {
		allowed = fmt.Sprintf("10.77.%d.0/28", b.Room)
	}
	settings := fmt.Sprintf("private_key=%x\npublic_key=%s\nallowed_ip=%s\nendpoint=%s\npersistent_keepalive_interval=15\n", private.Bytes(), b.Server, allowed, endpoint)
	if err = d.IpcSet(settings); err == nil {
		err = d.Up()
	}
	if err != nil {
		d.Close()
		return nil, err
	}
	return d, nil
}
func (b *bridge) serve() error {
	if !b.Mesh {
		return b.serveOne()
	}
	return b.serveMesh(netip.AddrPortFrom(netip.AddrFrom4([4]byte{127, 0, 0, 1}), b.Port))
}
func (b *bridge) serveMesh(gameAddr netip.AddrPort) error {
	if b.LanMode != "" {
		b.Mindustry = b.LanMode == "arc"
	}
	if err := b.servePeers(gameAddr); err != nil {
		return err
	}
	if b.Mindustry && strings.Contains(b.Protocol, "UDP") && b.Port != 20151 {
		go b.discoverArc(nil)
	} else if b.hasLAN() {
		b.startLAN(netip.AddrPortFrom(gameAddr.Addr(), b.LanPort))
	}
	return nil
}

func (b *bridge) servePeers(gameAddr netip.AddrPort) error {
	// The inbound listener and outbound proxies have different local addresses.
	incoming := &bridge{config: b.config, network: b.network}
	incoming.Slot = 2
	incoming.local = gameAddr
	incoming.remote = netip.AddrPortFrom(netip.AddrFrom4([4]byte{10, 77, byte(b.Room), byte(b.Slot)}), b.Port)
	if err := incoming.serveOne(); err != nil {
		return err
	}
	b.tcp, b.game = incoming.tcp, incoming.game
	for slot := 2; slot <= 9; slot++ {
		if slot == b.Slot {
			continue
		}
		out := &bridge{config: b.config, network: b.network}
		out.Slot = 3
		out.remote = netip.AddrPortFrom(netip.AddrFrom4([4]byte{10, 77, byte(b.Room), byte(slot)}), b.Port)
		if err := out.serveGuest(); err != nil {
			b.closeListeners()
			return err
		}
		b.peers = append(b.peers, out)
	}
	b.local = b.peers[0].local
	return nil
}

func (b *bridge) closeListeners() {
	if b.lan != nil {
		b.lan.close()
	}
	if b.replyOnly != nil {
		b.replyOnly.Close()
	}
	if mc := b.multicast.Load(); mc != nil {
		mc.Close()
	}
	if b.tcp != nil {
		b.tcp.Close()
	}
	if b.game != nil {
		b.game.Close()
	}
	for _, p := range b.peers {
		p.closeListeners()
	}
}
func (b *bridge) serveOne() error {
	if !b.remote.IsValid() {
		b.remote = netip.AddrPortFrom(netip.AddrFrom4([4]byte{10, 77, byte(b.Room), 2}), b.Port)
	}
	if b.Slot != 2 {
		return b.serveGuest()
	}
	if !b.local.IsValid() {
		b.local = netip.AddrPortFrom(netip.AddrFrom4([4]byte{127, 0, 0, 1}), b.Port)
	}
	if strings.Contains(b.Protocol, "TCP") {
		listener, err := b.network.ListenTCPAddrPort(b.remote)
		if err != nil {
			return err
		}
		b.tcp = listener
		go b.serveTCP(listener)
	}
	if strings.Contains(b.Protocol, "UDP") {
		pc, err := b.network.ListenUDPAddrPort(b.remote)
		if err != nil {
			b.closeListeners()
			return err
		}
		b.game = pc
		go b.serveUDP(pc)
	}
	return nil
}

// Reserve the entire protocol pair before publishing a local endpoint.
// Never race the game for its port, even if it starts after AlexB.
func (b *bridge) serveGuest() error {
	base := int(b.Port)
	if b.Mesh {
		base += int(b.remote.Addr().As4()[3]) - 2
	}
	for i := 0; i < 12000; i++ {
		port := uint16(20000 + (base+i)%12000)
		if port == b.Port || port == 20151 || b.hasLAN() && port == b.LanPort {
			continue
		}
		last := byte(1)
		if b.Mesh && b.remote.Addr().As4()[3] > 2 {
			last = b.remote.Addr().As4()[3]
		}
		addr := netip.AddrPortFrom(netip.AddrFrom4([4]byte{127, 0, 0, last}), port)
		var listener net.Listener
		var pc net.PacketConn
		var err error
		if strings.Contains(b.Protocol, "TCP") {
			listener, err = net.Listen("tcp4", addr.String())
			if err != nil {
				continue
			}
		}
		if strings.Contains(b.Protocol, "UDP") {
			pc, err = net.ListenPacket("udp4", addr.String())
			if err != nil {
				if listener != nil {
					listener.Close()
				}
				continue
			}
		} else if b.hasLAN() {
			// Even TCP games use UDP for LAN replies. This socket is send-only,
			// never a path into a TCP-only room's game traffic.
			b.replyOnly, err = net.ListenUDP("udp4", net.UDPAddrFromAddrPort(addr))
			if err != nil {
				listener.Close()
				continue
			}
		}
		b.local = addr
		if listener != nil {
			b.tcp = listener
			go b.serveTCP(listener)
		}
		if pc != nil {
			b.game = pc
			go b.serveUDP(pc)
			if !b.Mesh && b.Mindustry && b.Port != 20151 {
				go b.discoverArc(pc)
			}
		}
		return nil
	}
	return fmt.Errorf("未找到可用的本地转发端口")
}
func (b *bridge) dial(transport string, peer net.Addr) (net.Conn, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	if b.Slot == 2 {
		// Distinct loopback source addresses keep players separate at the game's socket.
		remote, err := netip.ParseAddrPort(peer.String())
		if err != nil {
			return nil, err
		}
		addr := net.IPv4(127, 0, 0, remote.Addr().As4()[3])
		dial := net.Dialer{}
		if transport == "tcp" {
			dial.LocalAddr = &net.TCPAddr{IP: addr}
		} else {
			dial.LocalAddr = &net.UDPAddr{IP: addr}
		}
		c, err := dial.DialContext(ctx, transport+"4", b.local.String())
		if err != nil && ctx.Err() == nil {
			c, err = (&net.Dialer{}).DialContext(ctx, transport+"4", b.local.String())
		}
		return c, err
	}
	if transport == "udp" {
		return b.network.DialUDPAddrPort(netip.AddrPort{}, b.remote)
	}
	return b.network.DialContextTCPAddrPort(ctx, b.remote)
}
func (b *bridge) serveTCP(l net.Listener) {
	defer l.Close()
	slots := make(chan struct{}, 64)
	for {
		c, e := l.Accept()
		if e != nil {
			return
		}
		select {
		case slots <- struct{}{}:
		default:
			c.Close()
			continue
		}
		go func() {
			defer func() { <-slots }()
			defer c.Close()
			target, e := b.dial("tcp", c.RemoteAddr())
			if e != nil {
				return
			}
			defer target.Close()
			done := make(chan bool, 2)
			pump := func(a, b net.Conn) {
				io.Copy(a, b)
				if h, ok := a.(interface{ CloseWrite() error }); ok {
					h.CloseWrite()
				}
				done <- true
			}
			go pump(target, c)
			go pump(c, target)
			<-done
			select {
			case <-done:
			case <-time.After(10 * time.Second):
			}
		}()
	}
}
func (b *bridge) serveUDP(l net.PacketConn) {
	defer l.Close()
	var mu sync.Mutex
	peers := map[string]net.Conn{}
	defer func() {
		mu.Lock()
		defer mu.Unlock()
		for _, c := range peers {
			c.Close()
		}
	}()
	data := make([]byte, 65535)
	for {
		n, from, err := l.ReadFrom(data)
		if err != nil {
			return
		}
		if b.Slot != 2 {
			src := from.(*net.UDPAddr)
			// Per-peer sockets only listen on loopback. Keep the sender's full
			// endpoint so games using different loopback aliases receive their
			// own replies, even if they reuse the same local UDP port.
			if !src.IP.IsLoopback() || src.AddrPort() == b.local {
				continue
			}
			if b.Mindustry && isArcQuery(data[:n]) {
				b.requests.Add(1)
				b.forwardSearch(l, from, data[:n])
				continue
			}
			if !b.Mindustry {
				b.requests.Add(1)
			}
		}
		key := from.String()
		mu.Lock()
		c := peers[key]
		if c == nil && len(peers) < 128 {
			c, err = b.dial("udp", from)
			if err != nil {
				mu.Unlock()
				continue
			}
			peers[key] = c
			go func() {
				defer func() { mu.Lock(); delete(peers, key); mu.Unlock(); c.Close() }()
				buf := make([]byte, 65535)
				for {
					c.SetReadDeadline(time.Now().Add(120 * time.Second))
					size, err := c.Read(buf)
					if err != nil {
						return
					}
					if _, err = l.WriteTo(buf[:size], from); err != nil {
						return
					}
					if b.Slot != 2 && !b.Mindustry {
						b.replies.Add(1)
					}
				}
			}()
		}
		mu.Unlock()
		if c != nil {
			c.SetReadDeadline(time.Now().Add(120 * time.Second))
			c.Write(data[:n])
		}
	}
}
func main() {
	k, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return
	}
	fmt.Println(hex.EncodeToString(k.PublicKey().Bytes()))
	input := bufio.NewScanner(os.Stdin)
	if !input.Scan() {
		return
	}
	var b bridge
	if json.Unmarshal(input.Bytes(), &b.config) != nil || !b.allowed() || !b.validPublicEndpoint() {
		fmt.Println("房间参数无效")
		return
	}
	endpoint, err := b.config.wireGuardEndpoint()
	if err != nil {
		fmt.Println("房间中转地址无效")
		return
	}
	d, err := b.start(endpoint, k)
	if err != nil {
		fmt.Println("无法启用 WireGuard")
		return
	}
	if err = b.serve(); err != nil {
		fmt.Println(err)
		return
	}
	defer b.closeListeners()
	go b.monitor(d)
	fmt.Println("ready")
	// The parent closes stdin on account change, disconnect or window close.
	for input.Scan() {
		if input.Text() == "ports" {
			ports := map[int]string{}
			for _, p := range b.peers {
				ports[int(p.remote.Addr().As4()[3])] = p.local.String()
			}
			json.NewEncoder(os.Stdout).Encode(ports)
		} else if input.Text() == "localPort" {
			fmt.Println(b.local.Port())
		} else if input.Text() == "health" {
			if b.recovering.Load() {
				fmt.Println("recovering")
			} else {
				fmt.Println("ready")
			}
		} else if input.Text() == "discovery" {
			fmt.Println(b.discoveryStatus())
		} else if input.Text() == "status" {
			state, _ := d.IpcGet()
			var ts int64
			for _, s := range strings.Split(state, "\n") {
				if strings.HasPrefix(s, "last_handshake_time_sec=") {
					ts, _ = strconv.ParseInt(strings.SplitN(s, "=", 2)[1], 10, 64)
				}
			}
			fmt.Println(ts)
		} else {
			break
		}
	}
}
