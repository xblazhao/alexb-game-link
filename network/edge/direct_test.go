package main

import (
	"crypto/ecdh"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"testing"
	"time"
)

func TestDirectUDP(t *testing.T) {
	w, endpoint, server := runHub(t)
	keys := [2]*ecdh.PrivateKey{}
	list := []map[string]any{}
	for i := 0; i < 2; i++ {
		keys[i], _ = ecdh.X25519().GenerateKey(rand.Reader)
		list = append(list, map[string]any{"key": hex.EncodeToString(keys[i].PublicKey().Bytes()), "room": 10, "slot": i + 2, "port": 49819, "protocol": "TCP+UDP"})
	}
	if e := json.NewEncoder(w).Encode(list); e != nil {
		t.Fatal(e)
	}
	echo, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	defer echo.Close()
	go func() {
		conn, e := echo.Accept()
		if e == nil {
			defer conn.Close()
			io.Copy(conn, conn)
		}
	}()
	host := bridge{local: echo.Addr().(*net.TCPAddr).AddrPort(), config: config{Room: 10, Slot: 2, Server: server, Port: 49819, Protocol: "TCP+UDP"}}
	guest := bridge{config: config{Room: 10, Slot: 3, Server: server, Port: 49819, Protocol: "TCP+UDP"}}
	if dev, e := host.start(endpoint, keys[0]); e != nil {
		t.Fatal(e)
	} else {
		t.Cleanup(dev.Close)
	}
	if e := host.serve(); e != nil {
		t.Fatal(e)
	}
	if dev, e := guest.start(endpoint, keys[1]); e != nil {
		t.Fatal(e)
	} else {
		t.Cleanup(dev.Close)
	}
	defer host.closeListeners()
	time.Sleep(500 * time.Millisecond)
	conn, e := guest.network.DialTCPAddrPort(host.remote)
	if e != nil {
		t.Fatal(e)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(4 * time.Second))
	msg := "AlexB direct UDP"
	conn.Write([]byte(msg))
	out := make([]byte, len(msg))
	if _, e := io.ReadFull(conn, out); e != nil || string(out) != msg {
		t.Fatal("wrong direct-link response", e)
	}
}
