package main

import (
	"crypto/ecdh"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestSimultaneousHosts(t *testing.T) {
	w, endpoint, server := runHub(t)
	var group int
	gamePort := testPort(t)
	const count = 8
	var nodes [count]bridge
	var keys [count]*ecdh.PrivateKey
	var list []map[string]any
	for i := range nodes {
		keys[i], _ = ecdh.X25519().GenerateKey(rand.Reader)
		list = append(list, map[string]any{"key": hex.EncodeToString(keys[i].PublicKey().Bytes()), "room": 15, "slot": i + 2, "mesh": true, "port": gamePort, "protocol": "TCP+UDP"})
	}
	if e := json.NewEncoder(w).Encode(list); e != nil {
		t.Fatal(e)
	}
	for i := range nodes {
		b := &nodes[i]
		b.config = config{Room: 15, Slot: i + 2, Server: server, Port: gamePort, Protocol: "TCP+UDP", Mesh: true, Mindustry: true}
		if dev, e := b.start(endpoint, keys[i]); e != nil {
			t.Fatal(e)
		} else {
			t.Cleanup(dev.Close)
			// The hub reads peer configuration asynchronously. A cold runner may
			// need the transport's first retry before it can forward game traffic.
			deadline := time.Now().Add(10 * time.Second)
			for {
				state, err := dev.IpcGet()
				if err != nil {
					t.Fatal(err)
				}
				if strings.Contains(state, "last_handshake_time_sec=") && !strings.Contains(state, "last_handshake_time_sec=0\n") {
					break
				}
				if time.Now().After(deadline) {
					t.Fatalf("peer %d did not connect to the test hub", i+2)
				}
				time.Sleep(10 * time.Millisecond)
			}
		}
		// Simulate eight different machines using distinct loopback IPs, with identical game ports.
		local := netip.AddrPortFrom(netip.AddrFrom4([4]byte{127, 0, 1, byte(i + 2)}), gamePort)
		tcp, e := net.Listen("tcp4", local.String())
		if e != nil {
			t.Fatal(e)
		}
		defer tcp.Close()
		udp, e := net.ListenPacket("udp4", local.String())
		if e != nil {
			t.Fatal(e)
		}
		defer udp.Close()
		go func() {
			for {
				c, e := tcp.Accept()
				if e != nil {
					return
				}
				c.Write([]byte{byte(i + 2)})
				c.Close()
			}
		}()
		go func() {
			buf := make([]byte, 512)
			for {
				n, from, e := udp.ReadFrom(buf)
				if e != nil {
					return
				}
				if isArcQuery(buf[:n]) {
					reply, _ := hex.DecodeString("0a416c6578422d54657374034d61700000000100000002000000a00772656c656173650000000008000019a7")
					reply[10] = byte('0' + i + 2)
					udp.WriteTo(reply, from)
				} else {
					udp.WriteTo([]byte{byte(i + 2)}, from)
				}
			}
		}()

		port := discoverySocket(t, b)
		if i == 0 {
			group = port
		}
		if e := b.serveMesh(local); e != nil {
			t.Fatal(e)
		}
	}
	for i := range nodes {
		defer nodes[i].closeListeners()
		waitGroup(t, &nodes[i])
	}
	verifyPaths := func() {
		t.Helper()
		for i := range nodes {
			for _, dst := range nodes[i].peers {
				slot := dst.remote.Addr().As4()[3]
				if slot > count+1 {
					continue
				}
				for _, proto := range []string{"tcp4", "udp4"} {
					c, e := net.DialTimeout(proto, dst.local.String(), 3*time.Second)
					if e != nil {
						t.Fatal(e)
					}
					c.SetDeadline(time.Now().Add(3 * time.Second))
					if proto == "udp4" {
						c.Write([]byte("test"))
					}
					data := make([]byte, 1)
					if _, e = io.ReadFull(c, data); e != nil || data[0] != slot {
						t.Fatalf("%d->%d %s: got %d, %v", i+2, slot, proto, data[0], e)
					}
					c.Close()
				}

			}
		}

		t.Logf("%d simultaneous hosts on game port %d, %d ordered pairs TCP + UDP passed", count, gamePort, count*(count-1))
	}
	verifyPaths()
	p, e := net.ListenUDP("udp4", nil)
	if e != nil {
		t.Fatal(e)
	}
	defer p.Close()
	for attempt := 1; attempt <= 38; attempt++ {
		p.SetDeadline(time.Now().Add(3 * time.Second))
		ip := "127.0.0.1"
		if attempt == 1 {
			ip = "227.2.7.7"
		}
		addr, _ := net.ResolveUDPAddr("udp4", ip+":"+strconv.Itoa(group))
		if _, e := p.WriteToUDP([]byte{254, 1}, addr); e != nil {
			t.Fatal(e)
		}
		found := map[byte]bool{}
		for len(found) < count-1 {
			data := make([]byte, 512)
			n, from, e := p.ReadFromUDP(data)
			if e != nil || n < 12 {
				t.Fatalf("reverse discovery round %d, %d/%d matches: %v", attempt, len(found), count-1, e)
			}
			slot := data[10] - '0'
			if slot < 3 || slot > count+1 {
				t.Fatal("unexpected target", slot)
			}
			port := int(data[n-2])*256 + int(data[n-1])
			if from.Port != port || from.IP.To4()[3] != slot {
				t.Fatalf("wrong peer mapping %v %v", from, port)
			}
			found[slot] = true
			if attempt == 1 {
				t.Logf("Creator discovered peer %d at %s", slot, from)
			}
		}
	}
	t.Log("38 discovery rounds with seven peers each passed")
	verifyPaths()
}
