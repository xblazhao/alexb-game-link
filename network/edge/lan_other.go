//go:build !windows

package main

import (
	"net"
	"net/netip"

	"golang.org/x/net/ipv4"
)

// The shipped companion is Windows-only. Keep portable networking tests
// usable on Unix without claiming a game listener on another OS.
func (b *bridge) listening() string { return "" }
func enablePacketInfo(s *net.UDPConn) error {
	return ipv4.NewPacketConn(s).SetControlMessage(ipv4.FlagDst, true)
}
func readDiscovery(s *net.UDPConn, data []byte) (int, netip.AddrPort, netip.Addr, error) {
	n, cm, src, err := ipv4.NewPacketConn(s).ReadFrom(data)
	if err != nil || cm == nil || src == nil {
		return 0, netip.AddrPort{}, netip.Addr{}, err
	}
	dst, _ := netip.AddrFromSlice(cm.Dst)
	return n, src.(*net.UDPAddr).AddrPort(), dst.Unmap(), err
}
