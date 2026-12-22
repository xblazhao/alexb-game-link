// Integration fixture. Uses only the tester's locally installed desktop.jar.
import java.net.*;
import java.nio.ByteBuffer;
import java.util.concurrent.*;
import mindustry.net.*;
import arc.net.Client;
public class ArcDiscovery {
 public static void main(String[] args)throws Exception{
   Client client=new Client(8192,8192,new ArcNetProvider.PacketSerializer());
   client.setDiscoveryPacket(()->new DatagramPacket(new byte[512],512));
   CountDownLatch found=new CountDownLatch(1);
   client.discoverHosts(Integer.parseInt(args[1]),"227.2.7.7",Integer.parseInt(args[2]),2500,packet->{
     Host h=NetworkIO.readServerData(1,packet.getAddress().getHostAddress(),ByteBuffer.wrap(packet.getData()));
     if("AlexB-Test".equals(h.name)&&(h.address+":"+h.port).equals(args[0])&&packet.getAddress().isLoopbackAddress()){
       System.out.println("Arc discovered "+h.name+" "+h.address+":"+h.port);
       found.countDown();
     }
   },()->{});
   boolean ok=found.await(5,TimeUnit.SECONDS);
   client.stop();
   System.exit(ok?0:1);
 }
}
