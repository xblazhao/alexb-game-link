package app.alexb.lobby;

import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

// The VPN carries only room unicast. Discovery traffic stays on this device
// except for requests made by a local game to the one configured game port.
final class LanDiscovery implements Closeable {
    private final InetSocketAddress host;
    private final InetAddress loop;
    private final InetAddress bind;
    private final int offset;
    private volatile LanDiscovery[] targets;
    private final int port;
    private final boolean tcp, arc;
    private final ConcurrentHashMap<InetSocketAddress,DatagramSocket> flows=new ConcurrentHashMap<>();
    private static final ScheduledExecutorService HALF_CLOSE=Executors.newSingleThreadScheduledExecutor(r->{
        Thread t=new Thread(r,"AlexB-TCP-drain");
        t.setDaemon(true);
        return t;
    });
    private final Set<Socket> streams=Collections.newSetFromMap(new ConcurrentHashMap<Socket,Boolean>());
    private final AtomicBoolean closed=new AtomicBoolean();
    private DatagramSocket game;
    int localPort(){return game==null||game.isClosed()?0:game.getLocalPort();}
    int slot(){return offset+2;}
    boolean isProxy(InetAddress address,int sourcePort){
        return sourcePort==localPort() && bind.equals(address);
    }
    void deliver(byte[] payload,int destinationPort)throws IOException{
        if(game!=null&&!closed.get())
            game.send(new DatagramPacket(payload,payload.length,loop,destinationPort));
    }
    private MulticastSocket multicast;
    private ServerSocket listener;
    private volatile boolean groupJoined;
    private final Set<DatagramSocket> searches=Collections.newSetFromMap(new ConcurrentHashMap<DatagramSocket,Boolean>());
    private final java.util.concurrent.atomic.AtomicInteger requests=new java.util.concurrent.atomic.AtomicInteger();
    private final java.util.concurrent.atomic.AtomicInteger replies=new java.util.concurrent.atomic.AtomicInteger();
    String status(){
        if(closed.get())return "本地转发不可用，请直接使用虚拟地址。";
        int received=0,returned=0;
        LanDiscovery[] peers=targets;
        if(peers!=null){
            for(LanDiscovery p:peers){
                received+=p.requests.get();
                returned+=p.replies.get();
            }
        }else{
            received=requests.get();
            returned=replies.get();
        }
        return (!arc?"UDP 转发":!groupJoined?"组播不可用，请用虚拟地址加入":"局域网搜房")+" · 收到请求 "+received+" · 返回游戏 "+returned;
    }

    LanDiscovery(String virtualHost,int port,boolean tcp,boolean arc)throws IOException{
        this(virtualHost,port,tcp,arc,2);
    }
    LanDiscovery(String virtualHost,int port,boolean tcp,boolean arc,int slot)throws IOException{
        offset=slot-2;
        bind=InetAddress.getByName("127.0.0."+(slot==2?1:slot));
        this.port=port;this.tcp=tcp;this.arc=arc;
        loop=InetAddress.getByName("127.0.0.1");
        host=new InetSocketAddress(virtualHost,port);
    }
    private static boolean local(InetAddress address){
        if(address.isLoopbackAddress())return true;
        try{return NetworkInterface.getByInetAddress(address)!=null;}
        catch(Exception e){return false;}
    }
    boolean start(){return start(true);}
    boolean start(boolean single){return start(single,0);}
    boolean start(boolean single,int reserved){
        for(int i=0;i<12000;i++){
            int candidate=20000+(port+offset+i)%12000;
            if(candidate==port||candidate==20151||candidate==reserved)continue;
            try{
                if(tcp) listener=new ServerSocket(candidate,16,bind);
                game=new DatagramSocket(candidate,bind);
                break;
            }catch(IOException busy){
                if(listener!=null)try{listener.close();}catch(IOException ignored){}
                listener=null;
            }
        }
        if(game==null){close();return false;}
        if(listener!=null)new Thread(this::accept,"AlexB-game-tcp").start();
        new Thread(()->receive(game,false),"AlexB-game-udp").start();
        if(single)listen(new LanDiscovery[]{this});
        return true;
    }
    void listen(LanDiscovery[] peers){
        targets=peers;
        if(arc&&port!=20151){
            try{
                multicast=new MulticastSocket(20151);
                InetAddress group=InetAddress.getByName("227.2.7.7");
                for(NetworkInterface nic:Collections.list(NetworkInterface.getNetworkInterfaces())){
                    try{
                        if(!nic.isUp()||nic.isLoopback()||!nic.supportsMulticast())continue;
                        multicast.joinGroup(new InetSocketAddress(group,20151),nic);
                        groupJoined=true;
                    }catch(IOException|RuntimeException ignored){}
                }
                if(!groupJoined){multicast.joinGroup(group);groupJoined=true;}
                new Thread(()->receive(multicast,true),"AlexB-game-search").start();
            }catch(Exception ignored){if(multicast!=null)multicast.close();}
        }
    }
    private void receive(DatagramSocket input,boolean queryOnly){
        byte[] buf=new byte[65535];
        while(!closed.get()){
            DatagramPacket pkt=new DatagramPacket(buf,buf.length);
            try{
                input.receive(pkt);
                InetAddress address=pkt.getAddress();
                if(pkt.getPort()==0||!local(address))continue;
                if(address.equals(bind)&&pkt.getPort()==localPort())continue;
                // A wildcard game socket can broadcast from the physical interface.
                // Answer such a socket on loopback. Keep an explicit loopback alias.
                InetSocketAddress source=new InetSocketAddress(address.isLoopbackAddress()?address:loop,pkt.getPort());
                boolean search=pkt.getLength()==2&&buf[0]==(byte)254&&buf[1]==1;
                if(queryOnly&&!search)continue;
                if(search||!arc)requests.incrementAndGet();
                if(arc&&search){
                    if(queryOnly&&targets!=null){
                        for(LanDiscovery peer:targets)try{peer.forwardSearch(source);}catch(IOException ignored){}
                    }else forwardSearch(source);
                    continue;
                }
                DatagramSocket remote=flow(source);
                if(remote!=null)remote.send(new DatagramPacket(buf,pkt.getLength(),host));
            }catch(IOException e){if(input.isClosed())return;}
        }
    }
    static boolean rewriteArcPort(byte[] data,int length,int mapped){
        int offset=0;
        for(int skip:new int[]{0,0,12,5,0}){
            offset+=skip;
            if(offset>=length)return false;
            offset+=1+(data[offset]&255);
        }
        if(offset+2>length)return false;
        data[offset]=(byte)(mapped>>>8);
        data[offset+1]=(byte)mapped;
        return true;
    }
    private synchronized void forwardSearch(InetSocketAddress source)throws IOException{
        if(closed.get()||searches.size()>=32)return;
        DatagramSocket socket=new DatagramSocket();
        try{
            socket.connect(host);
            socket.setSoTimeout(2500);
            socket.send(new DatagramPacket(new byte[]{-2,1},2,host));
        }catch(IOException ex){socket.close();throw ex;}
        searches.add(socket);
        new Thread(()->{
            try{
                DatagramPacket reply=new DatagramPacket(new byte[1400],1400);
                socket.receive(reply);
                if(reply.getLength()>0){
                    rewriteArcPort(reply.getData(),reply.getLength(),localPort());
                    game.send(new DatagramPacket(reply.getData(),reply.getLength(),source));
                    replies.incrementAndGet();
                }
            }catch(IOException ignored){}
            finally{searches.remove(socket);socket.close();}
        },"AlexB-discovery").start();
    }
    private synchronized DatagramSocket flow(InetSocketAddress source)throws IOException{
        if(closed.get())return null;
        DatagramSocket old=flows.get(source);
        if(old!=null)return old;
        if(flows.size()>=64)return null;
        DatagramSocket remote=new DatagramSocket();
        try{remote.connect(host);remote.setSoTimeout(60000);}
        catch(IOException e){remote.close();throw e;}
        flows.put(source,remote);
        new Thread(()->{
            byte[] reply=new byte[65535];
            try{
                while(!closed.get()){
                    DatagramPacket p=new DatagramPacket(reply,reply.length);
                    remote.receive(p);
                    game.send(new DatagramPacket(reply,p.getLength(),source));
                    if(!arc)replies.incrementAndGet();
                }
            }catch(IOException ignored){}
            finally{remote.close();flows.remove(source,remote);}
        },"AlexB-game-reply").start();
        return remote;
    }
    private void accept(){
        while(!closed.get()){
            try{
                Socket client=listener.accept();
                if(!client.getInetAddress().isLoopbackAddress()||streams.size()>=32){client.close();continue;}
                streams.add(client);
                new Thread(()->{
                    Socket remote=new Socket();streams.add(remote);
                    try{
                        if(closed.get()){release(client);release(remote);return;}
                        remote.connect(host,5000);
                        Pair pair=new Pair(client,remote);
                        new Thread(()->pair.pump(remote,client),"AlexB-game-in").start();
                        pair.pump(client,remote);
                    }catch(IOException e){release(client);release(remote);}
                },"AlexB-game-out").start();
            }catch(IOException e){return;}
        }
    }
    private final class Pair {
        private final Socket client,remote;
        private ScheduledFuture<?> drain;
        private boolean done;
        Pair(Socket client,Socket remote){this.client=client;this.remote=remote;}
        void pump(Socket a,Socket b){
            try{
                InputStream in=a.getInputStream();OutputStream out=b.getOutputStream();
                byte[] buf=new byte[16384];int n;
                while((n=in.read(buf))!=-1)out.write(buf,0,n);
                // End one direction only. Games may send the response after request EOF.
                b.shutdownOutput();
                synchronized(this){
                    if(done)return;
                    if(drain==null)drain=HALF_CLOSE.schedule(this::finish,10,TimeUnit.SECONDS);
                    else finish();
                }
            }catch(IOException e){finish();}
        }
        private synchronized void finish(){
            if(done)return;
            done=true;
            if(drain!=null)drain.cancel(false);
            release(client);release(remote);
        }
    }
    private void release(Socket s){try{s.close();}catch(IOException ignored){}streams.remove(s);}
    @Override public synchronized void close(){
        if(closed.getAndSet(true))return;
        if(listener!=null)try{listener.close();}catch(IOException ignored){}
        if(game!=null)game.close();
        if(multicast!=null)multicast.close();
        for(DatagramSocket s:flows.values())s.close();
        for(DatagramSocket s:searches)s.close();
        for(Socket s:streams)release(s);
    }
}
