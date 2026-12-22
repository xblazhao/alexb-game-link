package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/json"
	"fmt"
	"github.com/coder/websocket"
	"golang.zx2c4.com/wireguard/device"
	"net"
	"net/http"
	"os"
	"strings"
	"time"
)

//go:embed cloud.crt
var cloud []byte
var client = func() *http.Client {
	roots := x509.NewCertPool()
	if !roots.AppendCertsFromPEM(cloud) {
		panic("invalid cloud certificate")
	}
	return &http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}}, Timeout: 7 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}()

func (b *bridge) monitor(d *device.Device) {
	if len(b.Ticket) != 48 {
		return
	}
	start := time.Now()
	lastOK := start
	backup := false
	for {
		time.Sleep(2 * time.Second)
		data, _ := json.Marshal(map[string]string{"ticket": b.Ticket})
		resp, err := client.Post("https://selfhost.example.invalid:8989/api/networkCheck", "application/json", bytes.NewReader(data))
		if err == nil {
			var s struct {
				Active, Online *bool
				IdleMs         int64
			}
			err = json.NewDecoder(resp.Body).Decode(&s)
			resp.Body.Close()
			if err == nil && resp.StatusCode == 200 && s.Active != nil && s.Online != nil {
				if !*s.Active {
					os.Exit(0)
				}
				if *s.Online && s.IdleMs < 30000 {
					lastOK = time.Now()
					if !backup {
						b.recovering.Store(false)
					}
				} else if s.IdleMs >= 30000 && !backup {
					lastOK = time.Now().Add(-30 * time.Second)
				}
			}
		}
		if !backup && time.Since(lastOK) > 4*time.Second {
			backup = true
			go b.backup(d)
		}
		if time.Since(lastOK) > 5*time.Minute {
			os.Exit(0)
		}
		if time.Since(start) > 20*time.Second {
			time.Sleep(5 * time.Second)
		}
	}
}
func (b *bridge) backup(d *device.Device) { b.backupWith(context.Background(), d, client) }
func (b *bridge) backupWith(parent context.Context, d *device.Device, httpClient *http.Client) {
	state, _ := d.IpcGet()
	var port string
	for _, s := range strings.Split(state, "\n") {
		if strings.HasPrefix(s, "listen_port=") {
			port = strings.TrimPrefix(s, "listen_port=")
		}
	}
	if port == "" || port == "0" {
		return
	}
	relay, err := net.Dial("udp4", "127.0.0.1:"+port)
	if err != nil {
		return
	}
	defer relay.Close()
	delay := time.Second
	for {
		b.recovering.Store(true)
		started := time.Now()
		b.pipe(parent, d, relay, httpClient)
		b.recovering.Store(true)
		if time.Since(started) > 15*time.Second {
			delay = time.Second
		}
		select {
		case <-parent.Done():
			return
		case <-time.After(delay):
		}
		delay = min(12*time.Second, delay*2)
	}
}
func (b *bridge) pipe(parent context.Context, d *device.Device, relay net.Conn, httpClient *http.Client) {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	ws, _, e := websocket.Dial(ctx, "wss://selfhost.example.invalid:8989/room-wire", &websocket.DialOptions{HTTPClient: httpClient, HTTPHeader: http.Header{"X-Alexb-Network": []string{b.Ticket}}})
	if e != nil {
		return
	}
	defer ws.CloseNow()
	ws.SetReadLimit(2048)
	if d.IpcSet(fmt.Sprintf("public_key=%s\nendpoint=%s\n", b.Server, relay.LocalAddr())) != nil {
		return
	}
	b.recovering.Store(false)
	go func() {
		t := time.NewTicker(10 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				ping, done := context.WithTimeout(ctx, 6*time.Second)
				err := ws.Ping(ping)
				done()
				if err != nil {
					cancel()
					return
				}
			}
		}
	}()
	go func() {
		defer cancel()
		for {
			kind, data, err := ws.Read(ctx)
			if err != nil {
				return
			}
			if kind == websocket.MessageBinary {
				relay.Write(data)
			}
		}
	}()
	buf := make([]byte, 2048)
	for ctx.Err() == nil {
		relay.SetReadDeadline(time.Now().Add(time.Second))
		n, err := relay.Read(buf)
		if e, ok := err.(net.Error); ok && e.Timeout() {
			continue
		}
		if err != nil {
			return
		}
		write, done := context.WithTimeout(ctx, 5*time.Second)
		err = ws.Write(write, websocket.MessageBinary, buf[:n])
		done()
		if err != nil {
			return
		}
	}
}
