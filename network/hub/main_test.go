package main

import (
	"encoding/binary"
	"testing"
)

func TestRoomRules(t *testing.T) {
	r := newRouter()
	r.routes[258] = peer{Key: "host", Room: 1, Slot: 2, Protocol: "TCP+UDP", Port: 6567}
	r.routes[259] = peer{Key: "member", Room: 1, Slot: 3}
	r.routes[260] = peer{Key: "friend", Room: 1, Slot: 4}
	r.routes[514] = peer{Key: "other host", Room: 2, Slot: 2, Protocol: "TCP+UDP", Port: 6567}
	frame := func(src, dst, sp, dp uint16, proto byte) []byte {
		b := make([]byte, 40)
		b[0], b[3], b[9] = 0x45, 40, proto
		b[12], b[13], b[16], b[17] = 10, 77, 10, 77
		binary.BigEndian.PutUint16(b[14:], src)
		binary.BigEndian.PutUint16(b[18:], dst)
		binary.BigEndian.PutUint16(b[20:], sp)
		binary.BigEndian.PutUint16(b[22:], dp)
		return b
	}
	for _, proto := range []byte{6, 17} {
		reply := frame(258, 259, 6567, 45000, proto)
		if r.allowed(reply, 1) {
			t.Fatal("unsolicited host response")
		}
		req := frame(259, 258, 45000, 6567, proto)
		if !r.allowed(req, 1) || !r.allowed(reply, 2) || r.allowed(reply, 400) {
			t.Fatal("invalid flow lifetime")
		}
		for _, blocked := range [][]byte{frame(259, 258, 45000, 7777, proto), frame(259, 514, 45000, 6567, proto), frame(259, 260, 45000, 6567, proto), frame(261, 258, 45000, 6567, proto)} {
			if r.allowed(blocked, 2) {
				t.Fatal("out-of-room or invalid traffic")
			}
		}
		req[6] = 0x20
		if r.allowed(req, 2) {
			t.Fatal("fragment admitted")
		}
	}
	host := r.routes[258]
	host.Protocol = "UDP"
	r.routes[258] = host
	if r.allowed(frame(259, 258, 45000, 6567, 6), 3) {
		t.Fatal("TCP allowed in UDP-only room")
	}
	host.Protocol = "TCP"
	r.routes[258] = host
	if r.allowed(frame(259, 258, 45000, 6567, 17), 3) {
		t.Fatal("UDP allowed in TCP-only room")
	}
}

func TestRepeatedDiscoveryPreservesOtherPaths(t *testing.T) {
	r := newRouter()
	r.routes[258] = peer{Key:"host", Room:1, Slot:2, Mesh:true, Port:6567, Protocol:"TCP+UDP"}
	r.routes[259] = peer{Key:"member", Room:1, Slot:3, Mesh:true, Port:6567, Protocol:"TCP+UDP"}
	for port:=uint16(20000); port<20020; port++ {
		request:=testFrame(259,258,port,6567,17,false)
		if !r.allowed(request,100) { t.Fatal("game request rejected",port) }
		if !r.allowed(testFrame(258,259,6567,port,17,false),101) { t.Fatal("game response rejected",port) }
	}
	for cycle:=0;cycle<80;cycle++ {
		base:=uint16(21000+cycle*7)
		for port:=base;port<base+7;port++ {
			if !r.allowed(testFrame(259,258,port,6567,17,true),int64(cycle)) { t.Fatal("search request dropped",cycle,port) }
			if !r.allowed(testFrame(258,259,6567,port,17,true),int64(cycle)+1) { t.Fatal("search response dropped",cycle,port) }
		}
	}
	for source,flows:=range r.replies{if n:=len(flows);n>maxReturnPaths{t.Fatalf("route table for %d unbounded: %d",source,n)}}
	for port:=uint16(20000);port<20020;port++ {
		if !r.allowed(testFrame(258,259,6567,port,17,false),125) { t.Fatal("active game flow evicted",port) }
	}
}

func testFrame(src,dst,sp,dp uint16, proto byte,discovery bool) []byte {
	n:=40;if discovery{n=30}
	p:=make([]byte,n);p[0],p[3],p[9]=0x45,byte(n),proto
	p[12],p[13],p[14],p[15]=10,77,byte(src>>8),byte(src)
	p[16],p[17],p[18],p[19]=10,77,byte(dst>>8),byte(dst)
	binary.BigEndian.PutUint16(p[20:],sp);binary.BigEndian.PutUint16(p[22:],dp)
	if discovery {p[28],p[29]=254,1}
	return p
}
