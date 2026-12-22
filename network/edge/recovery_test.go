package main

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/hex"
	"github.com/coder/websocket"
	"net"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

type localTransport struct{ server *httptest.Server }

func (rt localTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	copy := r.Clone(r.Context())
	copy.URL.Scheme = "http"
	copy.URL.Host = rt.server.Listener.Addr().String()
	copy.Host = copy.URL.Host
	return http.DefaultTransport.RoundTrip(copy)
}
func TestRestoreSocket(t *testing.T) {
	var connections atomic.Int32
	resumed := make(chan struct{}, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ws, e := websocket.Accept(w, r, nil)
		if e != nil {
			return
		}
		defer ws.CloseNow()
		if connections.Add(1) == 1 {
			return
		}
		select {
		case resumed <- struct{}{}:
		default:
		}
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		defer cancel()
		ws.Read(ctx)
	}))
	defer srv.Close()
	server, _ := ecdh.X25519().GenerateKey(rand.Reader)
	key, _ := ecdh.X25519().GenerateKey(rand.Reader)
	b := bridge{config: config{Slot: 3, Room: 9, Port: 6567, Protocol: "TCP+UDP", Server: hex.EncodeToString(server.PublicKey().Bytes())}}
	local, e := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if e != nil {
		t.Fatal(e)
	}
	defer local.Close()
	d, e := b.start(local.LocalAddr().String(), key)
	if e != nil {
		t.Fatal(e)
	}
	httpClient := &http.Client{Transport: localTransport{srv}}
	ctx, cancel := context.WithCancel(context.Background())
	defer d.Close()
	done := make(chan struct{})
	defer func() {
		cancel()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Error("fallback still running after cancellation")
		}
	}()
	go func() { defer close(done); b.backupWith(ctx, d, httpClient) }()
	select {
	case <-resumed:
		t.Log("transport reconnected after forced close")
	case <-time.After(8 * time.Second):
		t.Fatal("no reconnect")
	}
}
