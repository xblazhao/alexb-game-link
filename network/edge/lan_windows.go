package main

import (
	"encoding/binary"
	"net"
	"net/netip"
	"os"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

var iphlpapi = windows.NewLazySystemDLL("iphlpapi.dll")
var getTCP = iphlpapi.NewProc("GetExtendedTcpTable")
var getUDP = iphlpapi.NewProc("GetExtendedUdpTable")

// The OWNER_PID tables let us skip all of our own sockets (tunnel, discovery,
// ephemeral outgoing flows) without opening a connection to the user's game.
func boundGamePort(tcp bool, port uint16, exclude uint32) bool {
	proc, class, row, offset := getUDP, uintptr(1), 12, 0 // UDP_TABLE_OWNER_PID
	if tcp {
		proc, class, row, offset = getTCP, 3, 24, 4 // TCP_TABLE_OWNER_PID_LISTENER
	}
	size := uint32(4096)
	for tries := 0; tries < 4 && size <= 16<<20; tries++ {
		data := make([]byte, size)
		if len(data) < 4 {
			return false
		}
		rc, _, _ := proc.Call(uintptr(unsafe.Pointer(&data[0])), uintptr(unsafe.Pointer(&size)), 0, windows.AF_INET, class, 0)
		if rc == uintptr(windows.ERROR_INSUFFICIENT_BUFFER) {
			continue
		}
		if rc != 0 {
			return false
		}
		n := int(binary.LittleEndian.Uint32(data))
		data = data[4:]
		for ; n > 0 && len(data) >= row; n, data = n-1, data[row:] {
			addr := binary.BigEndian.Uint32(data[offset:])
			if (addr == 0 || addr == 0x7f000001) && binary.BigEndian.Uint16(data[offset+4:]) == port && binary.LittleEndian.Uint32(data[row-4:]) != exclude {
				return true
			}
		}
		return false
	}
	return false
}

func (b *bridge) listening() string {
	if !b.Mesh && b.Slot != 2 {
		return ""
	}
	pid := uint32(os.Getpid())
	modes := []string{}
	for _, name := range []string{"TCP", "UDP"} {
		if strings.Contains(b.Protocol, name) && boundGamePort(name == "TCP", b.Port, pid) {
			modes = append(modes, name)
		}
	}
	return strings.Join(modes, "+")
}

// x/net/ipv4 does not expose the destination IP on Windows. Winsock's
// IP_PKTINFO lets us reject local unicast traffic sent to this same port.
func enablePacketInfo(s *net.UDPConn) error {
	raw, err := s.SyscallConn()
	if err != nil {
		return err
	}
	var sockErr error
	if err = raw.Control(func(fd uintptr) {
		sockErr = windows.SetsockoptInt(windows.Handle(fd), windows.IPPROTO_IP, windows.IP_PKTINFO, 1)
	}); err != nil {
		return err
	}
	return sockErr
}

func readDiscovery(s *net.UDPConn, data []byte) (int, netip.AddrPort, netip.Addr, error) {
	var meta [64]byte
	n, oob, _, from, err := s.ReadMsgUDPAddrPort(data, meta[:])
	// WSACMSGHDR has a native SIZE_T followed by two ints. Only
	// IP_PKTINFO was enabled, so the first IN_PKTINFO holds ipi_addr.
	const size = int(unsafe.Sizeof(uintptr(0)))
	var dst netip.Addr
	if err == nil && oob >= size+16 && binary.LittleEndian.Uint32(meta[size:]) == windows.IPPROTO_IP && binary.LittleEndian.Uint32(meta[size+4:]) == windows.IP_PKTINFO {
		dst = netip.AddrFrom4([4]byte(meta[size+8 : size+12]))
	}
	return n, from, dst, err
}
