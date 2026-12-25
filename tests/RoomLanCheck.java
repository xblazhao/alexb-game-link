package app.alexb.lobby;

import java.net.*;
import java.util.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.io.*;

/** Runs both on a JVM and via app_process on the isolated Android test device. */
public class RoomLanCheck {
    private static final String PREFIX="127.0.1.";
    private static final byte[] MAGIC={0,-1,-1,0,-2,-2,-2,-2,-3,-3,-3,-3,18,52,86,120};
    static void check(boolean ok,String note){if(!ok)throw new AssertionError(note);}
    static byte[] bytes(String s){return s.getBytes(StandardCharsets.UTF_8);}
    static DatagramPacket receive(DatagramSocket socket)throws Exception{
        socket.setSoTimeout(3200);
        DatagramPacket result=new DatagramPacket(new byte[1400],1400);
        socket.receive(result);
        return result;
    }
    static byte[] data(DatagramPacket p){return Arrays.copyOf(p.getData(),p.getLength());}
    static byte[] pong(int port){
        byte[] s=bytes("MCPE;Test;100;1.0;1;4;100;Map;Survival;1;"+port+";19133;");
        return ByteBuffer.allocate(35+s.length).put((byte)28).put(new byte[16]).put(MAGIC)
            .putShort((short)s.length).put(s).array();
    }
    static byte[] world(int port){
        byte[] name=bytes("测试世界");
        return ByteBuffer.allocate(20+name.length).order(ByteOrder.LITTLE_ENDIAN)
            .putInt(1010).putInt(port).put((byte)name.length).put(name).put((byte)0)
            .putShort((short)4200).put((byte)0).putInt(1).put((byte)8).put((byte)2).put((byte)1).array();
    }
    static byte[] rts(int port)throws Exception{
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        DataOutputStream d=new DataOutputStream(out);
        d.writeUTF("com.corrodinggames.rts");
        d.writeInt(176);
        d.writeInt(0);
        d.writeUTF(port==0?"ping":"pong");
        if(port!=0)d.writeInt(port);
        return out.toByteArray();
    }
    static void exercise(String mode,boolean onAndroid)throws Exception{
        boolean custom=mode.equals("bedrockCustom"),rusted=mode.equals("rusted");
        if(custom)mode="bedrock";
        boolean bedrock=mode.equals("bedrock"),javaAd=mode.equals("java"),terra=mode.equals("terraria");
        String group=bedrock||terra||rusted?"":javaAd?"224.0.2.60":"239.27.55.66";
        InetAddress loop=InetAddress.getByName("127.0.0.1");
        InetAddress peer=InetAddress.getByName(PREFIX+3);
        try(ServerSocket tcp=new ServerSocket(0,2,peer);
            DatagramSocket discover=new DatagramSocket(rusted?5005:terra?8888:javaAd?4445:0,loop);
            DatagramSocket game=new DatagramSocket(discover.getLocalPort(),peer);
            DatagramSocket join=new DatagramSocket();
            LanDiscovery proxy=new LanDiscovery(peer.getHostAddress(),bedrock?game.getLocalPort():tcp.getLocalPort(),true,false,3)){
            int port=bedrock?game.getLocalPort():tcp.getLocalPort(),searchPort=custom?19132:discover.getLocalPort();
            check(proxy.start(false,searchPort),"proxy failed");
            try(RoomLan a=new RoomLan(PREFIX,2,port,bedrock,mode,group,searchPort,Arrays.asList(proxy));
                RoomLan b=new RoomLan(PREFIX,3,port,bedrock,mode,group,searchPort,Collections.emptyList())){
                a.start();b.start();
                // Both emulated devices share the OS multicast group here.
                // Only the sender should see the locally generated packet.
                if(javaAd||terra)a.stopCapture();else b.stopCapture();
                if(bedrock&&!custom){
                    check(a.status().contains("等待"),"must not grab game port");
                    a.update(false,true);
                    a.update(false,false);
                    a.update(false,true);
                }
                DatagramPacket result;
                if(rusted){
                    byte[] ping=rts(0);
                    if(onAndroid){
                        join.setBroadcast(true);
                        join.send(new DatagramPacket(ping,ping.length,InetAddress.getByName("255.255.255.255"),5005));
                    }else a.forward(ping,5005);
                    DatagramPacket q=receive(discover);
                    check(Arrays.equals(data(q),ping)&&q.getPort()==5005,"fixed query");
                    byte[] reply=rts(port);
                    check(!RoomLan.rusted(reply,true,port+1),"wrong announced port");
                    discover.send(new DatagramPacket(reply,reply.length,q.getAddress(),5005));
                    result=receive(discover);
                    check(Arrays.equals(data(result),rts(proxy.localPort())),"fixed port response");
                }else if(terra){
                    byte[] ad=world(port);
                    check(!RoomLan.terraria(ad,port+1),"other server");
                    for(int i=0;i<ad.length-1;i++)check(!RoomLan.terraria(Arrays.copyOf(ad,i),port),"truncated");
                    if(onAndroid){
                        join.setBroadcast(true);
                        join.send(new DatagramPacket(ad,ad.length,InetAddress.getByName("255.255.255.255"),8888));
                    }else b.forward(ad,port);
                    result=receive(discover);
                    check(Arrays.equals(data(result),world(proxy.localPort())),"Terraria mapped TCP port");
                }else if(javaAd){
                    int other=port==25565?25566:25565;
                    b.forward(bytes("[MOTD]Test[/MOTD][AD]"+other+"[/AD]"),other);
                    check(b.status().contains("开放端口 "+other),"missing Java warning");
                    byte[] ad=bytes("[MOTD]Test[/MOTD][AD]"+port+"[/AD]");
                    if(onAndroid)join.send(new DatagramPacket(ad,ad.length,InetAddress.getByName(group),4445));
                    else b.forward(ad,port);
                    result=receive(discover);
                    check(!b.status().contains("开放端口"),"stale Java warning");
                    check(Arrays.equals(data(result),bytes("[MOTD]Test[/MOTD][AD]"+proxy.localPort()+"[/AD]")),"java port");
                }else{
                    byte[] request=bedrock?ByteBuffer.allocate(33).put((byte)1).putLong(100).put(MAGIC).array():bytes("find game");
                    if(onAndroid){
                        join.setBroadcast(true);
                        join.send(new DatagramPacket(request,request.length,
                            InetAddress.getByName(bedrock?"255.255.255.255":group),searchPort));
                        System.out.println("Android listener: "+a.status());
                    }else a.forward(request,join.getLocalPort());
                    DatagramPacket q=receive(discover);
                    check(Arrays.equals(request,data(q)),"incorrect query");
                    byte[] reply=bedrock?pong(port):bytes("world found");
                    discover.send(new DatagramPacket(reply,reply.length,q.getSocketAddress()));
                    result=receive(join);
                    check(Arrays.equals(data(result),bedrock?pong(proxy.localPort()):reply),"incorrect reply");
                }
                check(proxy.isProxy(result.getAddress(),result.getPort()),"wrong slot");
                if(bedrock){
                    join.send(new DatagramPacket(bytes("join"),4,result.getSocketAddress()));
                    DatagramPacket j=receive(game);
                    check(Arrays.equals(data(j),bytes("join")),"UDP join failed");
                }else{
                    tcp.setSoTimeout(3500);
                    try(Socket s=new Socket(result.getAddress(),result.getPort());Socket r=tcp.accept()){
                        r.setSoTimeout(3500);
                        s.getOutputStream().write(45);
                        check(r.getInputStream().read()==45,"TCP join failed");
                    }
                }
                System.out.println("PASS "+mode+" discovery -> "+result.getSocketAddress()+" -> game "+port);
            }
        }
    }
    static void autoRelease()throws Exception{
        // The device must regain its wildcard game socket even if a
        // different player stays online and keeps hosting.
        int port;
        try(DatagramSocket select=new DatagramSocket()){port=select.getLocalPort();}
        try(RoomLan agent=new RoomLan(PREFIX,3,port,true,"query","",port,Collections.emptyList())){
            agent.start();
            agent.update(false,true);
            Thread.sleep(1050);
            agent.update(false,true);
            agent.yieldToGame();
            agent.update(false,true);
            try(DatagramSocket game=new DatagramSocket(port)){
                agent.update(true,true);
                check(game.isBound(),"game not bound");
            }
        }
        System.out.println("PASS automatic game port release");
    }
    public static void main(String[] args)throws Exception{
        check(!RoomLan.allowed("query","224.0.0.251",5353,7777),"system");
        check(!RoomLan.allowed("query","10.77.1.2",10000,7777),"unicast");
        check(!RoomLan.allowed("query","239.10.2.1",1900,7777),"ssdp");
        for(String mode:new String[]{"query","bedrock","bedrockCustom","java","terraria","rusted"}){
            exercise(mode,args.length>0);
            Thread.sleep(120);
        }
        autoRelease();
    }
}
