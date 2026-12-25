package app.alexb.lobby;

import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/** Only the two agents speak ALD1, inside WireGuard. No received frame
 * specifies a local IP, arbitrary destination port or reply socket. */
final class RoomLan implements Closeable {
    private static final int LIMIT=1200, HEADER=9;
    private static final byte[] MAGIC={0,-1,-1,0,-2,-2,-2,-2,-3,-3,-3,-3,18,52,86,120};
    private final int slot, gamePort, port, control;
    private final String mode,group;
    private final boolean announcement;
    final boolean samePort;
    private final Map<Integer,LanDiscovery> proxies=new HashMap<>();
    private final InetAddress[] peers=new InetAddress[10];
    private final DatagramSocket wire;
    private final Set<DatagramSocket> queries=Collections.newSetFromMap(new ConcurrentHashMap<DatagramSocket,Boolean>());
    private final Map<Integer,Pending> pending=new LinkedHashMap<>();
    private final Map<Long,Long> recent=new LinkedHashMap<>();
    private final AtomicInteger sent=new AtomicInteger(), delivered=new AtomicInteger();
    private volatile MulticastSocket capture;
    private final List<MulticastSocket> directed=new ArrayList<>();
    private final Set<Integer> rustedPending=Collections.newSetFromMap(new ConcurrentHashMap<Integer,Boolean>());
    private volatile int javaMismatch;
    private volatile long mismatchUntil;
    private long coolUntil;
    private volatile boolean sharedListener;
    private byte[] lastLocal;
    private long lastLocalTime;
    private int lastLocalPort;
    private volatile String message="等待搜房";
    private int sequence=ThreadLocalRandom.current().nextInt();
    private final Budget outbound=new Budget(), inbound=new Budget();
    private static final class Budget {
        long next;
        int count;
        synchronized boolean take(){
            long now=System.nanoTime();
            if(now>=next){next=now+1000000000L;count=0;}
            return ++count<=24;
        }
    }
    private static final class Pending {
        final int port;
        final long expiry=System.nanoTime()+3000000000L;
        Pending(int p){port=p;}
    }
    static boolean allowed(String mode,String group,int port,int gamePort){
        if(port<1024||port>65535||port==1900||port==3702||port==5353||port==5355||port==17500)return false;
        if(!group.isEmpty()){
            String[] parts=group.split("\\.",-1);
            if(parts.length!=4)return false;
            for(String s:parts)if(!s.matches("0|[1-9][0-9]{0,2}")||Integer.parseInt(s)>255)return false;
            int first=Integer.parseInt(parts[0]);
            if(first<224||first>239||group.startsWith("224.0.0."))return false;
        }
        return "query".equals(mode)||"announce".equals(mode)
            ||("terraria".equals(mode)&&group.isEmpty()&&port==8888)
            ||("java".equals(mode)&&group.equals("224.0.2.60")&&port==4445)
            ||("rusted".equals(mode)&&port==5005&&group.isEmpty())
            ||("bedrock".equals(mode)&&(port==19132||port==gamePort)&&group.isEmpty());
    }
    RoomLan(String prefix,int slot,int gamePort,boolean udp,String mode,String group,int port,
            Collection<LanDiscovery> local)throws IOException{
        if(!allowed(mode,group,port,gamePort))throw new IOException("无效的搜房规则");
        this.mode=mode;this.slot=slot;this.port=port;this.gamePort=gamePort;this.group=group;
        samePort=udp&&port==gamePort&&!mode.equals("java")&&!mode.equals("terraria");
        announcement=mode.equals("announce")||mode.equals("java")||mode.equals("terraria");
        control=gamePort==39771?39772:39771;
        for(int i=2;i<=9;i++)peers[i]=InetAddress.getByName(prefix+i);
        for(LanDiscovery p:local)proxies.put(p.slot(),p);
        wire=new DatagramSocket(control,peers[slot]);
    }
    void start(){
        new Thread(this::receive,"AlexB-LAN-wire").start();
        update(false,false);
    }
    // Hand the original port back before switching from the lobby to a game.
    // Only the multicast collector pauses. Existing games and the peer
    // responder continue to use their own sockets throughout the handoff.
    synchronized void yieldToGame(){
        if(!samePort||wire.isClosed())return;
        stopCapture();
        coolUntil=System.nanoTime()+3000000000L;
        message="等待游戏启动";
    }
    synchronized void update(boolean localGame,boolean peerHosting){
        if(wire.isClosed())return;
        if(samePort&&(announcement?!localGame:!peerHosting)){
            stopCapture();
            message="自动搜房 · 等待游戏开服";
        }else{
            // Linux multicast binds also conflict with a subsequent exclusive
            // wildcard bind. Leave a gap between automatic discovery windows.
            sharedListener=localGame;
            if(!localGame&&coolUntil!=0&&System.nanoTime()<coolUntil)return;
            listen();
            if(capture==null&&localGame&&!announcement)message="本机游戏使用该端口，可应答队友搜房";
        }
    }
    String status(){
        String hint=javaMismatch!=0&&System.nanoTime()<mismatchUntil
            ?"检测到 Java 版开放端口 "+javaMismatch+"，请用该端口重建房间":message;
        return hint+" · 已转发 "+sent.get()+" · 已送达 "+delivered.get();
    }
    synchronized void listen(){
        if(wire.isClosed()||capture!=null)return;
        MulticastSocket socket=null;
        try{
            socket=new MulticastSocket(null);
            socket.setReuseAddress(true);
            InetAddress addr=InetAddress.getByName(group.isEmpty()?"255.255.255.255":group);
            // A specific destination keeps the relay out of the unicast
            // reply path and prevents it from observing unrelated traffic.
            socket.bind(new InetSocketAddress(addr,port));
            if(!group.isEmpty()){
                boolean joined=false;
                for(NetworkInterface nic:Collections.list(NetworkInterface.getNetworkInterfaces())){
                    try{
                        if(!nic.isUp()||!nic.supportsMulticast()||nic.isLoopback())continue;
                        socket.joinGroup(new InetSocketAddress(addr,port),nic);
                        joined=true;
                    }catch(IOException|RuntimeException ignored){}
                }
                if(!joined)socket.joinGroup(addr);
            }
            socket.setSoTimeout(samePort?400:1000);
            final MulticastSocket s=socket;
            capture=s;
            message="局域网搜房已开启";
            new Thread(()->capture(s),"AlexB-LAN-local").start();
            if(mode.equals("rusted")&&!samePort)listenDirected();
        }catch(IOException|RuntimeException ex){
            if(socket!=null)socket.close();
            message="本机搜房监听不可用，可尝试按地址加入";
        }
    }
    // Some Wi-Fi games send to the subnet's broadcast, not 255.255.255.255.
    private void listenDirected(){
        try{
            Set<InetAddress> seen=new HashSet<>();
            for(NetworkInterface nic:Collections.list(NetworkInterface.getNetworkInterfaces())){
                if(!nic.isUp()||nic.isLoopback())continue;
                for(InterfaceAddress info:nic.getInterfaceAddresses()){
                    InetAddress dst=info.getBroadcast();
                    if(!(dst instanceof Inet4Address)||!seen.add(dst)||seen.size()>8)continue;
                    MulticastSocket s=new MulticastSocket(null);
                    try{
                        s.setReuseAddress(true);
                        s.bind(new InetSocketAddress(dst,port));
                        directed.add(s);
                        new Thread(()->capture(s),"AlexB-LAN-subnet").start();
                    }catch(IOException|RuntimeException ex){s.close();}
                }
            }
        }catch(IOException|RuntimeException ignored){}
    }
    synchronized void stopCapture(){
        for(MulticastSocket s:directed)s.close();
        directed.clear();
        if(capture!=null)capture.close();
        capture=null;
        message="已释放搜房端口";
    }
    private void capture(MulticastSocket s){
        long opened=System.nanoTime();
        while(!s.isClosed()&&(!samePort||sharedListener||System.nanoTime()-opened<400000000L)){
            DatagramPacket p=new DatagramPacket(new byte[LIMIT+1],LIMIT+1);
            try{
                s.receive(p);
                InetAddress ip=p.getAddress();
                if(!ip.isLoopbackAddress()&&NetworkInterface.getByInetAddress(ip)==null)continue;
                boolean ours=false;
                for(LanDiscovery proxy:proxies.values())if(proxy.isProxy(ip,p.getPort()))ours=true;
                if(!ours)forward(Arrays.copyOf(p.getData(),p.getLength()),p.getPort());
            }catch(SocketTimeoutException ignored){}
            catch(IOException|RuntimeException e){break;}
        }
        synchronized(this){
            if(capture==s){
                stopCapture();
                if(samePort)message="自动搜房中";
            }
        }
    }
    private boolean valid(byte[] data){
        if(data.length==0||data.length>LIMIT)return false;
        if(mode.equals("rusted"))return rusted(data,false,gamePort);
        if(mode.equals("terraria"))return terraria(data,gamePort);
        if(mode.equals("java")){
            String text=new String(data,StandardCharsets.UTF_8);
            return text.startsWith("[MOTD]")&&text.endsWith("[/MOTD][AD]"+gamePort+"[/AD]")
                &&text.indexOf("[AD]")==text.lastIndexOf("[AD]");
        }
        return !mode.equals("bedrock")||(data.length>=25&&(data[0]==1||data[0]==2)&&magic(data,9));
    }
    private static final byte[] RTS="com.corrodinggames.rts".getBytes(StandardCharsets.US_ASCII);
    static boolean rusted(byte[] data,boolean reply,int gamePort){
        if(data.length!=2+RTS.length+8+6+(reply?4:0))return false;
        ByteBuffer b=ByteBuffer.wrap(data);
        if(b.getShort()!=RTS.length)return false;
        for(byte ch:RTS)if(b.get()!=ch)return false;
        return b.getInt()>0&&b.getInt()==0&&b.getShort()==4
            &&b.getInt()==(reply?0x706f6e67:0x70696e67)
            &&(!reply||b.getInt()==gamePort);
    }
    private void checkJavaPort(byte[] data){
        String ad=new String(data,StandardCharsets.UTF_8);
        int start=ad.lastIndexOf("[/MOTD][AD]");
        if(!ad.startsWith("[MOTD]")||start<6||!ad.endsWith("[/AD]")||ad.indexOf("[AD]")!=start+7)return;
        String n=ad.substring(start+11,ad.length()-5);
        if(!n.matches("[1-9][0-9]{0,4}"))return;
        int actual=Integer.parseInt(n);
        if(actual<=65535){
            javaMismatch=actual==gamePort?0:actual;
            mismatchUntil=System.nanoTime()+10000000000L;
        }
    }
    // Steam 1.4.6 LAN uses a little-endian port in a periodic world advert.
    // Validate both .NET length-prefixed strings before forwarding any bytes.
    static boolean terraria(byte[] data,int port){
        if(data.length<20||data.length>LIMIT)return false;
        ByteBuffer buf=ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
        if(buf.getInt()!=1010||buf.getInt()!=port)return false;
        for(int i=0;i<2;i++){
            if(!buf.hasRemaining())return false;
            int size=buf.get()&255;
            if(size>=128){
                if(!buf.hasRemaining())return false;
                int hi=buf.get()&255;
                if(hi==0||hi>9)return false;
                size=(size&127)+(hi<<7);
            }
            if((i==0&&size==0)||size>buf.remaining())return false;
            try{
                StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(data,buf.position(),size));
            }catch(java.nio.charset.CharacterCodingException ex){return false;}
            buf.position(buf.position()+size);
        }
        if(buf.remaining()<9||buf.remaining()>11||buf.getShort()==0||(buf.get()&255)>1)return false;
        int difficulty=buf.getInt(),max=buf.get()&255,players=buf.get()&255;
        if(difficulty<0||difficulty>3||max==0||players>max)return false;
        while(buf.hasRemaining())if((buf.get()&255)>1)return false;
        return true;
    }
    private static boolean magic(byte[] payload,int offset){
        for(int i=0;i<MAGIC.length;i++)if(payload[offset+i]!=MAGIC[i])return false;
        return true;
    }
    static byte[] pong(byte[] data,int mapped){
        if(data.length<35||data[0]!=28||!magic(data,17)
            ||((data[33]&255)*256+(data[34]&255))!=data.length-35)return null;
        String[] parts=new String(data,35,data.length-35,StandardCharsets.UTF_8).split(";",-1);
        if(!parts[0].equals("MCPE"))return null;
        if(parts.length<=10)return data;
        parts[10]=Integer.toString(mapped);
        byte[] body=String.join(";",parts).getBytes(StandardCharsets.UTF_8);
        return ByteBuffer.allocate(35+body.length).put(data,0,33).putShort((short)body.length).put(body).array();
    }
    private void send(int slot,int type,int id,byte[] payload)throws IOException{
        byte[] frame=ByteBuffer.allocate(HEADER+payload.length).putInt(0x414c4431)
            .put((byte)type).putInt(id).put(payload).array();
        wire.send(new DatagramPacket(frame,frame.length,peers[slot],control));
    }
    synchronized void forward(byte[] data,int sourcePort){
        if(mode.equals("java")&&data.length<=LIMIT)checkJavaPort(data);
        if(!valid(data)||sourcePort<1024||wire.isClosed()||!outbound.take())return;
        long now=System.nanoTime();
        if((mode.equals("terraria")||mode.equals("rusted")||lastLocalPort==sourcePort)&&now-lastLocalTime<250000000L&&Arrays.equals(data,lastLocal))return;
        lastLocalPort=sourcePort;lastLocalTime=now;lastLocal=data;
        int id=++sequence;
        if(!announcement){
            if(pending.size()>=80)pending.remove(pending.keySet().iterator().next());
            pending.put(id,new Pending(sourcePort));
        }
        for(int i=2;i<=9;i++)if(i!=slot)
            try{send(i,announcement?3:1,id,data);}catch(IOException ignored){}
        sent.incrementAndGet();
    }
    private void receive(){
        while(!wire.isClosed()){
            DatagramPacket p=new DatagramPacket(new byte[HEADER+LIMIT+1],HEADER+LIMIT+1);
            try{
                wire.receive(p);
                if(p.getPort()!=control||p.getLength()<=HEADER||p.getLength()>HEADER+LIMIT)continue;
                int from=p.getAddress().getAddress()[3]&255;
                if(from<2||from>9||from==slot||!p.getAddress().equals(peers[from]))continue;
                ByteBuffer frame=ByteBuffer.wrap(p.getData());
                if(frame.getInt()!=0x414c4431)continue;
                int type=frame.get(),id=frame.getInt();
                if(type<1||type>3||announcement!=(type==3)||!inbound.take())continue;
                long key=((long)from<<40)|((long)type<<32)|(id&0xffffffffL);
                Long last=recent.get(key);
                long now=System.nanoTime();
                if(last!=null&&now-last<3000000000L)continue;
                if(recent.size()>=128)recent.remove(recent.keySet().iterator().next());
                recent.put(key,now);
                byte[] data=Arrays.copyOfRange(p.getData(),HEADER,p.getLength());
                if(type!=2&&!valid(data))continue;
                if(type==1){query(from,id,data);continue;}
                LanDiscovery proxy=proxies.get(from);
                if(proxy==null)continue;
                int target=port;
                if(type==2){
                    Pending request;
                    synchronized(this){request=pending.get(id);}
                    if(request==null||request.expiry<now)continue;
                    target=request.port;
                    if(mode.equals("bedrock"))data=pong(data,proxy.localPort());
                    if(mode.equals("rusted")){
                        if(!rusted(data,true,gamePort))continue;
                        ByteBuffer.wrap(data).putInt(data.length-4,proxy.localPort());
                        target=port;
                    }
                    if(data==null)continue;
                }else if(mode.equals("terraria")){
                    ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN).putInt(4,proxy.localPort());
                }else if(mode.equals("java")){
                    String text=new String(data,StandardCharsets.UTF_8);
                    data=(text.substring(0,text.lastIndexOf("[AD]"))+"[AD]"+proxy.localPort()+"[/AD]").getBytes(StandardCharsets.UTF_8);
                }
                proxy.deliver(data,target);
                delivered.incrementAndGet();
                if(samePort&&type==2&&!sharedListener){
                    synchronized(this){
                        stopCapture();
                        coolUntil=System.nanoTime()+6000000000L;
                        message="已收到队友搜房回复";
                    }
                }
            }catch(IOException|RuntimeException ignored){if(wire.isClosed())return;}
        }
    }
    private synchronized void query(int from,int id,byte[] data)throws IOException{
        if(wire.isClosed()||queries.size()>=16)return;
        boolean fixed=mode.equals("rusted");
        if(fixed&&!rustedPending.add(from))return;
        DatagramSocket search;
        try{
            search=fixed?new MulticastSocket(null):new DatagramSocket(0,InetAddress.getByName("127.0.0.1"));
        }catch(IOException ex){rustedPending.remove(from);throw ex;}
        queries.add(search);
        new Thread(()->{
            try{
                // Rusted Warfare always answers UDP 5005 at the requester's
                // IP. A per-peer alias keeps concurrent requests separate.
                if(fixed){
                    search.setReuseAddress(true);
                    search.bind(new InetSocketAddress("127.0.0."+(10+from),port));
                }
                search.connect(InetAddress.getByName("127.0.0.1"),mode.equals("bedrock")?gamePort:port);
                search.setSoTimeout(1800);
                search.send(new DatagramPacket(data,data.length,search.getRemoteSocketAddress()));
                DatagramPacket packet=new DatagramPacket(new byte[LIMIT+1],LIMIT+1);
                search.receive(packet);
                if(packet.getLength()>0&&packet.getLength()<=LIMIT){
                    byte[] answer=Arrays.copyOf(packet.getData(),packet.getLength());
                    if(!fixed||rusted(answer,true,gamePort))send(from,2,id,answer);
                }
            }catch(IOException|RuntimeException ignored){}
            finally{queries.remove(search);search.close();if(fixed)rustedPending.remove(from);}
        },"AlexB-LAN-query").start();
    }
    @Override public synchronized void close(){
        wire.close();
        stopCapture();
        pending.clear();
        for(DatagramSocket s:queries)s.close();
    }
}
