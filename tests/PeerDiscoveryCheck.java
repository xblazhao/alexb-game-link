package app.alexb.lobby;
import java.net.*;
import java.util.*;
public class PeerDiscoveryCheck {
 public static void main(String[] args)throws Exception{
  InetAddress loop=InetAddress.getByName("127.0.0.1");
  try(DatagramSocket a=new DatagramSocket(29671,InetAddress.getByName("127.0.1.3"));
      DatagramSocket b=new DatagramSocket(29671,InetAddress.getByName("127.0.1.4"));
      DatagramSocket game=new DatagramSocket();
      LanDiscovery pa=new LanDiscovery("127.0.1.3",29671,true,true,3);
      LanDiscovery pb=new LanDiscovery("127.0.1.4",29671,true,true,4)){
    if(!pa.start(false)||!pb.start(false))throw new AssertionError("peer bind");
    pa.listen(new LanDiscovery[]{pa,pb});
    game.setSoTimeout(3500);
    game.send(new DatagramPacket(new byte[]{-2,1},2,InetAddress.getByName("227.2.7.7"),20151));
    for(DatagramSocket s:new DatagramSocket[]{a,b}){
        s.setSoTimeout(3500);
        DatagramPacket q=new DatagramPacket(new byte[30],30);s.receive(q);
        byte[] data=new byte[24];data[0]=0;
        s.send(new DatagramPacket(data,data.length,q.getSocketAddress()));
    }
    Set<String> found=new HashSet<>();
    for(int i=0;i<2;i++){
        DatagramPacket reply=new DatagramPacket(new byte[512],512);game.receive(reply);
        int port=((reply.getData()[22]&255)<<8)|(reply.getData()[23]&255);
        if(port!=reply.getPort())throw new AssertionError("wrong mapping");
        found.add(reply.getAddress().getHostAddress()+":"+port);
    }
    if(!found.contains("127.0.0.3:"+pa.localPort())||!found.contains("127.0.0.4:"+pb.localPort()))throw new AssertionError("duplicate responses "+found);
    System.out.println("Android LAN proxy: two hosts, one game port, separate routes "+found);
  }
 }
}
