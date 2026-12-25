// The lobby owns this process. Only decrypted WireGuard frames enter the
// switch, and no packet is ever written to a kernel interface or system route.
package main

import (
	"bufio"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun"
	"log"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

type peer struct {
	Mesh     bool
	LAN      bool
	Key      string
	Room     int
	Slot     int
	Port     uint16
	Protocol string
}

func (p peer) ip() string { return fmt.Sprintf("10.77.%d.%d", p.Room, p.Slot) }

type flow struct {
	remote, proto byte
	port          uint16
}
type returnPath struct {
	until int64
	discovery bool
}

// Eight participants may each originate repeated searches, short-lived game
// sockets and their replies. Expired entries are removed before an active path
// is ever evicted. Keep a hard per-source bound against malformed guests.
const maxReturnPaths = 4096

type router struct {
	sync.Mutex
	peers   map[string]peer
	routes  map[uint16]peer
	replies map[uint16]map[flow]returnPath
	packets chan []byte
	events  chan tun.Event
	closed  chan struct{}
}

func newRouter() *router {
	return &router{peers: make(map[string]peer), routes: make(map[uint16]peer), replies: make(map[uint16]map[flow]returnPath), packets: make(chan []byte, 2048), events: make(chan tun.Event), closed: make(chan struct{})}
}
func (r *router) Name() (string, error)    { return "alexb-room", nil }
func (r *router) File() *os.File           { return nil }
func (r *router) MTU() (int, error)        { return 1380, nil }
func (r *router) BatchSize() int           { return 1 }
func (r *router) Events() <-chan tun.Event { return r.events }
func (r *router) Close() error             { close(r.closed); close(r.events); return nil }
func (r *router) Read(b [][]byte, s []int, off int) (int, error) {
	select {
	case <-r.closed:
		return 0, os.ErrClosed
	case p := <-r.packets:
		s[0] = copy(b[0][off:], p)
		return 1, nil
	}
}
func (r *router) Write(b [][]byte, off int) (int, error) {
	r.Lock()
	defer r.Unlock()
	for _, buf := range b {
		p := buf[off:]
		if !r.allowed(p, time.Now().Unix()) {
			continue
		}
		select {
		case r.packets <- append([]byte(nil), p...):
		default:
		}
	}
	return len(b), nil
}
func (r *router) allowed(p []byte, now int64) bool {
	// Drop options, fragmented IP packets, multicast, inter-room and self-directed traffic.
	if len(p) < 28 || p[0] != 0x45 || int(binary.BigEndian.Uint16(p[2:])) != len(p) || binary.BigEndian.Uint16(p[6:])&0x3fff != 0 {
		return false
	}
	if p[12] != 10 || p[13] != 77 || p[16] != 10 || p[17] != 77 || p[14] != p[18] || p[15] == p[19] {
		return false
	}
	proto := p[9]
	if proto != 17 && (proto != 6 || len(p) < 40) {
		return false
	}
	src, dst := binary.BigEndian.Uint16(p[14:]), binary.BigEndian.Uint16(p[18:])
	sport, dport := binary.BigEndian.Uint16(p[20:]), binary.BigEndian.Uint16(p[22:])

	source, fromOK := r.routes[src]
	dest, toOK := r.routes[dst]
	if !fromOK || !toOK || sport == 0 || dport == 0 {
		return false
	}
	// Discovery is an opt-in, framed channel between two room agents. It
	// never opens the secondary game/discovery port on the virtual network
	// or creates a return path to an arbitrary socket.
	control := uint16(39771)
	if source.Port == control {
		control++
	}
	if proto == 17 && dport == control && sport == control {
		return source.LAN && source.Mesh && dest.LAN && dest.Mesh &&
			source.Port == dest.Port && len(p) >= 38 && len(p) <= 1237 &&
			int(binary.BigEndian.Uint16(p[24:])) == len(p)-20 &&
			string(p[28:32]) == "ALD1" && p[32] >= 1 && p[32] <= 3
	}
	// Only peers that opted into sharing can receive a new game connection.
	if sport == source.Port && (source.Slot == 2 || source.Mesh) && (proto != 6 || p[33]&0x12 != 2) {
		f := flow{byte(src), proto, dport}
		if path := r.replies[dst][f]; path.until > now {
			// The Arc clients close the per-search socket after the first response.
			if path.discovery {
				delete(r.replies[dst], f)
			} else {
				r.replies[dst][f] = returnPath{until: now + 300}
			}
			return true
		}
	}
	if (dest.Slot != 2 && !dest.Mesh) || dport != dest.Port ||
		dest.Protocol == "TCP" && proto != 6 || dest.Protocol == "UDP" && proto != 17 {
		return false
	}
	flows := r.replies[src]
	if flows == nil {
		flows = make(map[flow]returnPath)
		r.replies[src] = flows
	}
	f := flow{byte(dst), proto, sport}
	// Each refresh fans out to up to seven ephemeral UDP ports. Never let
	// unanswered discovery probes starve active sessions or new connections.
	discovery := proto == 17 && len(p) == 30 && p[28] == 254 && p[29] == 1
	if len(flows) >= maxReturnPaths && flows[f].until <= now {
		var oldest flow
		var expires int64
		for k, v := range flows {
			if v.until <= now {
				delete(flows, k)
			} else if v.discovery && (expires == 0 || v.until < expires) {
				oldest, expires = k, v.until
			}
		}
		if len(flows) >= maxReturnPaths {
			if expires == 0 {return false}
			delete(flows, oldest)
		}
	}
	previous := flows[f]
	if discovery && (previous.discovery || previous.until <= now) {
		flows[f] = returnPath{until: now + 4, discovery: true}
	} else {
		flows[f] = returnPath{until: now + 300}
	}
	return true
}
func (r *router) configure(d *device.Device, list []peer) error {
	peers := map[string]peer{}
	routes := map[uint16]peer{}
	for _, p := range list {
		if _, e := hex.DecodeString(p.Key); e != nil || len(p.Key) != 64 || p.Room < 1 || p.Room > 254 || p.Slot < 2 || p.Slot > 9 || p.Port == 0 || (p.Protocol != "TCP" && p.Protocol != "UDP" && p.Protocol != "TCP+UDP") {
			return fmt.Errorf("invalid peer")
		}
		addr := uint16(p.Room*256 + p.Slot)
		if routes[addr].Key != "" || peers[p.Key].Key != "" {
			return fmt.Errorf("duplicate peer")
		}
		peers[p.Key] = p
		routes[addr] = p
	}
	var cfg strings.Builder
	for k, p := range r.peers {
		if peers[k] != p {
			fmt.Fprintf(&cfg, "public_key=%s\nremove=true\n", k)
		}
	}
	for k, p := range peers {
		if r.peers[k] != p {
			fmt.Fprintf(&cfg, "public_key=%s\nallowed_ip=%s/32\n", k, p.ip())
		}
	}
	if cfg.Len() == 0 {
		return nil
	}
	// Never hold the switch lock while WireGuard drains a removed peer.
	if e := d.IpcSet(cfg.String()); e != nil {
		return e
	}
	r.Lock()
	defer r.Unlock()
	for addr := range r.replies {
		if r.routes[addr] != routes[addr] {
			delete(r.replies, addr)
			continue
		}
		for f := range r.replies[addr] {
			remote := addr&0xff00 | uint16(f.remote)
			if r.routes[remote] != routes[remote] {
				delete(r.replies[addr], f)
			}
		}
	}
	r.peers = peers
	r.routes = routes
	return nil
}
func main() {
	port := 51820
	if len(os.Args) == 2 {
		port, _ = strconv.Atoi(os.Args[1])
		if port < 1 || port > 65535 {
			log.Fatal("bad port")
		}
	}
	key, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		log.Fatal(err)
	}
	r := newRouter()
	// stdout is a framed JSON control channel. WireGuard's default logger uses
	// stdout even for errors, so route diagnostics explicitly to stderr.
	d := device.NewDevice(r, conn.NewDefaultBind(), &device.Logger{Verbosef: device.DiscardLogf, Errorf: log.New(os.Stderr, "room: ", log.LstdFlags).Printf})
	defer d.Close()
	if e := d.IpcSet(fmt.Sprintf("private_key=%x\nlisten_port=%d\n", key.Bytes(), port)); e != nil {
		log.Fatal(e)
	}
	if e := d.Up(); e != nil {
		log.Fatal(e)
	}
	out := json.NewEncoder(os.Stdout)
	out.Encode(map[string]any{"public": hex.EncodeToString(key.PublicKey().Bytes())})
	go func() {
		for range time.Tick(time.Second) {
			config, e := d.IpcGet()
			if e != nil {
				return
			}
			var pub string
			seen := map[string]int64{}
			traffic := map[string]int64{}
			for _, line := range strings.Split(config, "\n") {
				k, v, _ := strings.Cut(line, "=")
				switch k {
				case "public_key":
					pub = v
				case "last_handshake_time_sec":
					seen[pub], _ = strconv.ParseInt(v, 10, 64)
				case "rx_bytes":
					traffic[pub], _ = strconv.ParseInt(v, 10, 64)
				}
			}
			if e = out.Encode(map[string]any{"seen": seen, "traffic": traffic}); e != nil {
				return
			}
		}
	}()
	scan := bufio.NewScanner(os.Stdin)
	scan.Buffer(make([]byte, 4096), 1<<20)
	for scan.Scan() {
		var list []peer
		if json.Unmarshal(scan.Bytes(), &list) != nil || r.configure(d, list) != nil {
			log.Fatal("invalid room configuration")
		}
	}
}
