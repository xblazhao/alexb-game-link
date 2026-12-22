package main

import (
	"encoding/json"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"testing"
	"time"
)

// Keep test sockets off the user's game and Arc discovery ports. Tests reserve
// their multicast sockets before starting the bridge, even when several share
// one computer and every emulated machine needs its own discovery endpoint.
func discoverySocket(t *testing.T, b *bridge) int {
	t.Helper()
	s, e := net.ListenUDP("udp4", nil)
	if e != nil {
		t.Fatal(e)
	}
	b.multicast.Store(s)
	t.Cleanup(func() { s.Close() })
	return s.LocalAddr().(*net.UDPAddr).Port
}

func runHub(t *testing.T) (io.Writer, string, string) {
	t.Helper()
	bin := os.Getenv("ALEXB_TEST_HUB")
	if bin == "" {
		bin = filepath.Join(t.TempDir(), "alexb-test-hub.exe")
		if out, err := exec.Command(filepath.Join(runtime.GOROOT(), "bin", "go"), "build", "-o", bin, "../hub").CombinedOutput(); err != nil {
			t.Fatalf("build isolated hub: %v %s", err, out)
		}
	}
	s, e := net.ListenUDP("udp4", nil)
	if e != nil {
		t.Fatal(e)
	}
	port := strconv.Itoa(s.LocalAddr().(*net.UDPAddr).Port)
	s.Close()
	cmd := exec.Command(bin, port)
	w, e := cmd.StdinPipe()
	if e != nil {
		t.Fatal(e)
	}
	r, e := cmd.StdoutPipe()
	if e != nil {
		t.Fatal(e)
	}
	cmd.Stderr = os.Stderr
	if e := cmd.Start(); e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() {
		w.Close()
		exited := make(chan error, 1)
		go func() { exited <- cmd.Wait() }()
		select {
		case e := <-exited:
			if e != nil {
				t.Error(e)
			}
		case <-time.After(5 * time.Second):
			cmd.Process.Kill()
			<-exited
			t.Error("test hub failed to close")
		}
	})
	var info struct{ Public string }
	dec := json.NewDecoder(r)
	if err := dec.Decode(&info); err != nil || len(info.Public) != 64 {
		t.Fatal("hub handshake failed", err)
	}
	// Continue draining periodic status messages for long-running stress tests.
	go func() {
		for {
			var raw json.RawMessage
			if err := dec.Decode(&raw); err != nil {
				return
			}
		}
	}()
	return w, "127.0.0.1:" + port, info.Public
}

func waitGroup(t *testing.T, b *bridge) {
	t.Helper()
	for until := time.Now().Add(4 * time.Second); time.Now().Before(until); {
		if b.groupJoined.Load() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("no interface joined the discovery group")
}

func testPort(t *testing.T) uint16 {
	t.Helper()
	l, e := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 1, 2)})
	if e != nil {
		t.Fatal(e)
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).AddrPort().Port()
}
