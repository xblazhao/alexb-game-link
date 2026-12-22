package app.alexb.lobby;
import java.net.*;
import java.lang.reflect.Field;
public class DiscoveryCheck {
 public static void main(String[] args)throws Exception {
   InetAddress ip=InetAddress.getByName("127.0.0.1");
   try(ServerSocket busy=new ServerSocket(0,1,ip);
       LanDiscovery lan=new LanDiscovery("127.0.0.1",busy.getLocalPort(),true,true)){
     if(!lan.start()||lan.localPort()==busy.getLocalPort())throw new AssertionError(lan.status());
   }
   try(DatagramSocket host=new DatagramSocket(0,ip);DatagramSocket local=new DatagramSocket(0,ip); DatagramSocket blocked=new DatagramSocket(21874,ip);
       LanDiscovery lan=new LanDiscovery("127.0.0.1",49874,true,true)){
     // Separate test endpoint stands in for the remote device's virtual IP.
     Field remote=LanDiscovery.class.getDeclaredField("host");
     remote.setAccessible(true);remote.set(lan,host.getLocalSocketAddress());
     if(!lan.start())throw new AssertionError(lan.status());
     if(lan.localPort()==49874||lan.localPort()==21874)throw new AssertionError("collision");
     try(ServerSocket tcp=new ServerSocket(49874);DatagramSocket udp=new DatagramSocket(49874)){
       System.out.println("TCP/UDP 49874 free after connect, mapped to "+lan.localPort());
     }
     host.setSoTimeout(3000);local.setSoTimeout(3000);
     for(byte[] data:new byte[][]{{-2,1},{9,8,7}}){
       local.send(new DatagramPacket(data,data.length,ip,lan.localPort()));
       DatagramPacket p=new DatagramPacket(new byte[64],64);
       host.receive(p);host.send(p);local.receive(p);
     }
     Thread.sleep(80);
     System.out.println(lan.status());
     if(!lan.status().contains("收到请求 1 · 返回游戏 1"))throw new AssertionError(lan.status());
   }
 }
}
