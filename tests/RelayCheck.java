package app.alexb.lobby;

import java.io.*;
import java.net.*;
import java.util.Arrays;

/** Exercise the Android transport in a plain JVM. Only loopback endpoints are used. */
public final class RelayCheck {
    private static final InetAddress LOOP = InetAddress.getLoopbackAddress();

    public static void main(String[] args) throws Exception {
        check("UDP", RelayCheck::udp);
        check("stats", RelayCheck::stats);
        check("TCP", RelayCheck::tcp);
        if (errors != 0) throw new AssertionError(errors + " failed checks");
    }

    private interface TestCase { void run() throws Exception; }
    private static int errors;
    private static void check(String name, TestCase test) {
        try {
            test.run();
            System.out.println(name + " passed");
        } catch (Exception | AssertionError failure) {
            errors++;
            System.err.println(name + " failed: " + failure);
        }
    }

    private static void udp() throws Exception {
        InetAddress alias = InetAddress.getByName("127.0.0.8");
        try (DatagramSocket host = new DatagramSocket(0, LOOP);
             DatagramSocket client = new DatagramSocket(0, alias);
             LanDiscovery lan = new LanDiscovery("127.0.0.1", host.getLocalPort(), false, false)) {
            if (!lan.start()) throw new AssertionError(lan.status());
            roundTrip(host, client, LOOP, lan.localPort());
        }
    }

    private static void roundTrip(DatagramSocket host, DatagramSocket client,
                                  InetAddress target, int port) throws Exception {
        host.setSoTimeout(1800);
        client.setSoTimeout(1800);
        byte[] sent = {5, 6, 9};
        client.send(new DatagramPacket(sent, sent.length, target, port));
        DatagramPacket packet = new DatagramPacket(new byte[64], 64);
        host.receive(packet);
        host.send(packet);
        client.receive(packet);
        if (!packet.getAddress().equals(target) || packet.getPort() != port ||
                !Arrays.equals(sent, Arrays.copyOf(packet.getData(), packet.getLength())))
            throw new AssertionError("incorrect UDP response");
    }

    private static void stats() throws Exception {
        try (DatagramSocket host = new DatagramSocket(0, LOOP);
             DatagramSocket other = new DatagramSocket(0, LOOP);
             DatagramSocket client = new DatagramSocket(0, LOOP);
             LanDiscovery a = new LanDiscovery("127.0.0.1", host.getLocalPort(), false, false, 2);
             LanDiscovery b = new LanDiscovery("127.0.0.1", other.getLocalPort(), false, false, 3)) {
            if (!a.start(false) || !b.start(false)) throw new AssertionError("failed to bind");
            a.listen(new LanDiscovery[]{a,b});
            roundTrip(host, client, LOOP, a.localPort());
            roundTrip(other, client, InetAddress.getByName("127.0.0.3"), b.localPort());
            Thread.sleep(100);
            if (!a.status().contains("收到请求 2 · 返回游戏 2")) throw new AssertionError(a.status());
        }
    }

    private static void tcp() throws Exception {
        try (ServerSocket host = new ServerSocket(0, 1, LOOP);
             LanDiscovery lan = new LanDiscovery("127.0.0.1", host.getLocalPort(), true, false);
             Socket client = new Socket()) {
            if (!lan.start()) throw new AssertionError(lan.status());
            host.setSoTimeout(2000);
            client.connect(new InetSocketAddress(LOOP, lan.localPort()), 2000);
            client.setSoTimeout(2500);
            try (Socket peer = host.accept()) {
                peer.setSoTimeout(2500);
                client.getOutputStream().write(101);
                client.shutdownOutput();
                if (peer.getInputStream().read() != 101 || peer.getInputStream().read() != -1)
                    throw new AssertionError("missing request EOF");
                peer.getOutputStream().write(202);
                peer.shutdownOutput();
                if (client.getInputStream().read() != 202 || client.getInputStream().read() != -1)
                    throw new AssertionError("missing reply after request EOF");
            }
        }
    }
}
