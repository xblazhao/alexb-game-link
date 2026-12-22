package main

import (
	"crypto/ecdh"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"strconv"
	"testing"
	"time"
)

func TestDiscovery(t *testing.T) {
	w, endpoint, server := runHub(t)
	busyTCP, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer busyTCP.Close()
	gamePort := busyTCP.Addr().(*net.TCPAddr).AddrPort().Port()
	candidate := uint16(20000 + gamePort%12000)
	var nodes [2]bridge
	var keys [2]*ecdh.PrivateKey
	var list []map[string]any
	for i := range nodes {
		keys[i], err = ecdh.X25519().GenerateKey(rand.Reader)
		if err != nil {
			t.Fatal(err)
		}
		list = append(list, map[string]any{"key": hex.EncodeToString(keys[i].PublicKey().Bytes()), "room": 11, "slot": i + 2, "port": gamePort, "protocol": "TCP+UDP"})
	}
	if e := json.NewEncoder(w).Encode(list); e != nil {
		t.Fatal(e)
	}
	for i := range nodes {
		b := &nodes[i]
		b.config = config{Room: 11, Slot: i + 2, Server: server, Port: gamePort, Protocol: "TCP+UDP", Mindustry: true}
		if dev, e := b.start(endpoint, keys[i]); e != nil {
			t.Fatal(e)
		} else {
			t.Cleanup(dev.Close)
		}
	}
	host := nodes[0].network
	addr := netip.AddrPortFrom(netip.MustParseAddr("10.77.11.2"), gamePort)
	u, e := host.ListenUDPAddrPort(addr)
	if e != nil {
		t.Fatal(e)
	}
	defer u.Close()
	answer, _ := hex.DecodeString("0a416c6578422d54657374034d61700000000100000002000000a00772656c656173650000000008000019a7")
	go func() {
		data := make([]byte, 1024)
		for {
			n, from, err := u.ReadFrom(data)
			if err != nil {
				return
			}
			if n == 2 && data[0] == 254 && data[1] == 1 {
				u.WriteTo(answer, from)
			}
		}
	}()
	tcp, e := host.ListenTCPAddrPort(addr)
	if e != nil {
		t.Fatal(e)
	}
	defer tcp.Close()
	go func() {
		client, err := tcp.Accept()
		if err == nil {
			defer client.Close()
			io.Copy(client, client)
		}
	}()
	busyUDP, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: int(candidate)})
	if err != nil {
		t.Fatal(err)
	}
	defer busyUDP.Close()
	group := discoverySocket(t, &nodes[1])
	if e := nodes[1].serve(); e != nil {
		t.Fatal(e)
	}
	mapped := nodes[1].local.Port()
	if mapped == gamePort || mapped == candidate {
		t.Fatal("port collision")
	}
	game, err := net.ListenPacket("udp4", busyTCP.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer game.Close()
	t.Log("mapped", mapped)
	time.Sleep(700 * time.Millisecond)
	defer nodes[1].closeListeners()
	waitGroup(t, &nodes[1])
	probe, e := net.ListenUDP("udp4", nil)
	if e != nil {
		t.Fatal(e)
	}
	defer probe.Close()
	if nodes[1].requests.Load() != 0 || nodes[1].replies.Load() != 0 {
		t.Fatal("nonzero initial counts")
	}
	for _, x := range []string{nodes[1].local.String(), "227.2.7.7:" + strconv.Itoa(group)} {
		to, _ := net.ResolveUDPAddr("udp4", x)
		probe.SetDeadline(time.Now().Add(3 * time.Second))
		if _, err := probe.WriteToUDP([]byte{254, 1}, to); err != nil {
			t.Fatal(err)
		}
		buf := make([]byte, 512)
		n, src, err := probe.ReadFromUDP(buf)
		if err != nil || !src.IP.IsLoopback() || n != len(answer) || string(buf[:n-2]) != string(answer[:n-2]) || uint16(buf[n-2])<<8|uint16(buf[n-1]) != mapped {
			t.Fatalf("%s search: %v %v", x, src, err)
		}
		t.Log("found", src, "via", x)
		time.Sleep(25 * time.Millisecond)
		t.Log(nodes[1].discoveryStatus())
	}
	if nodes[1].requests.Load() < 2 || nodes[1].replies.Load() < 2 {
		t.Fatal("missing discovery stats")
	}
	if cp := os.Getenv("ALEXB_ARC_CP"); cp != "" {
		cmd := exec.Command("java", "-cp", cp, "ArcDiscovery", nodes[1].local.String(), strconv.Itoa(int(gamePort)), strconv.Itoa(group))
		out, e := cmd.CombinedOutput()
		t.Log(string(out))
		if e != nil {
			t.Fatal(e)
		}
	}
	sock, e := net.DialTimeout("tcp4", nodes[1].local.String(), 2*time.Second)
	if e != nil {
		t.Fatal(e)
	}
	defer sock.Close()
	sock.SetDeadline(time.Now().Add(3 * time.Second))
	sock.Write([]byte("join"))
	out := make([]byte, 4)
	if _, e = io.ReadFull(sock, out); e != nil || string(out) != "join" {
		t.Fatal("join failed", e)
	}
}
