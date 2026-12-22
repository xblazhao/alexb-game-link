package main

import (
	"bufio"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"testing"
)

func TestGuest(t *testing.T) {
	if os.Getenv("ALEXB_TEST_GUEST") != "1" {
		t.Skip()
	}
	k, _ := ecdh.X25519().GenerateKey(rand.Reader)
	fmt.Println(hex.EncodeToString(k.PublicKey().Bytes()))
	var b bridge
	reader := bufio.NewScanner(os.Stdin)
	if !reader.Scan() || json.Unmarshal(reader.Bytes(), &b.config) != nil || b.Slot <= 2 {
		t.Fatal("invalid guest")
	}
	if _, e := b.start("selfhost.example.invalid:51820", k); e != nil {
		t.Fatal(e)
	}
	if e := b.serve(); e != nil {
		t.Fatal(e)
	}
	fmt.Println(b.local.Port())
	reader.Scan()
}
