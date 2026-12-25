package app.alexb.lobby;

import android.app.*;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkRequest;
import android.net.NetworkCapabilities;
import android.os.*;
import com.wireguard.android.backend.GoBackend;
import com.wireguard.android.backend.Tunnel;
import com.wireguard.config.Config;
import com.wireguard.crypto.Key;
import com.wireguard.crypto.KeyPair;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import okhttp3.*;
import okio.ByteString;
import org.json.JSONObject;

// The encrypted transport is local to this foreground service. No custom VPN driver,
// routes to the public Internet, or keys in WebView storage.
public final class GameNetwork extends Service implements Tunnel {
    static volatile KeyPair next;
    static volatile String active = "";
    static volatile String failure = "";
    static volatile GameNetwork current;
    static volatile boolean clientOpen;
    static final String STOP="app.alexb.STOP";
    private static final ExecutorService jobs=Executors.newSingleThreadExecutor();
    private static final OkHttpClient http=new OkHttpClient.Builder()
        .connectTimeout(6,TimeUnit.SECONDS).readTimeout(8,TimeUnit.SECONDS)
        .followRedirects(false).pingInterval(10,TimeUnit.SECONDS).build();
    private volatile boolean ended;
    private volatile DatagramSocket local, uplink;
    private volatile SocketAddress internal;
    private volatile WebSocket backup;
    private volatile boolean fallback,recovering;
    private volatile boolean preferBackup;
    private volatile int generation;
    private final ScheduledExecutorService repair=Executors.newSingleThreadScheduledExecutor();
    private ScheduledFuture<?> pending;
    private int attempts;
    private ConnectivityManager manager;
    private ConnectivityManager.NetworkCallback routes;
    static String health(){
        GameNetwork g=current;
        return g==null?"stopped":g.recovering?"recovering":"ready";
    }
    private GoBackend backend;
    private volatile LanDiscovery discovery;
    private volatile RoomLan lan;
    static void leavingLobby(){
        GameNetwork g=current;
        RoomLan currentLan=g==null?null:g.lan;
        if(currentLan!=null)currentLan.yieldToGame();
    }
    private volatile String lanFailure="";
    private InetAddress gameIP;
    private int gamePort;
    private String gameProtocol;
    private final java.util.ArrayList<LanDiscovery> proxies=new java.util.ArrayList<>();
    private android.net.wifi.WifiManager.MulticastLock multicastLock;
    static String discoveryStatus(){
        GameNetwork g=current;
        if(g==null)return "";
        RoomLan l=g.lan;
        if(l!=null)return l.status();
        if(!g.lanFailure.isEmpty())return g.lanFailure;
        return g.discovery==null?"":g.discovery.status();
    }
    private String ticket, site;
    private long lastOK;
    private volatile boolean up;
    @Override public String getName(){return "AlexB";}
    @Override public void onStateChange(Tunnel.State state){
        if(state==State.DOWN&&!ended&&up)shutdown("系统已断开游戏专网");
        if(state==State.UP)up=true;
    }
    static void stop(){
        GameNetwork service=current;
        if(service!=null)service.shutdown("");
    }
    private synchronized void shutdown(String reason){
        if(ended)return;
        ended=true;
        if(current==this){current=null;active="";failure=reason;}
        generation++;
        repair.shutdownNow();
        if(manager!=null&&routes!=null){
            try{manager.unregisterNetworkCallback(routes);}catch(IllegalArgumentException ignored){}
        }
        if(local!=null)local.close();
        if(uplink!=null)uplink.close();
        if(backup!=null)backup.cancel();
        if(lan!=null)lan.close();
        for(LanDiscovery p:proxies)p.close();proxies.clear();
        if(multicastLock!=null&&multicastLock.isHeld())multicastLock.release();
        jobs.execute(()->{
            try{if(backend!=null)backend.setState(this,State.DOWN,null);}catch(Exception ignored){}
        });
        stopSelf();
    }
    @Override public void onDestroy(){shutdown("");super.onDestroy();}
    // Swiping the lobby away should not tear down an ongoing game.
    // The foreground notification, VPN system controls and explicit disconnect remain active.
    @Override public void onTaskRemoved(Intent rootIntent){
        clientOpen = false;
        super.onTaskRemoved(rootIntent);
    }
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int id){
        if(intent==null||STOP.equals(intent.getAction())){shutdown("");return START_NOT_STICKY;}
        if(current==this&&!ended)return START_NOT_STICKY;
        if(ended){stopSelf(id);return START_NOT_STICKY;}
        current=this;failure="";ended=false;
        NotificationManager nm=getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("game","游戏专网",NotificationManager.IMPORTANCE_LOW));
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,Main.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop=PendingIntent.getService(this,0,new Intent(this,GameNetwork.class).setAction(STOP),PendingIntent.FLAG_IMMUTABLE);
        startForeground(518,new Notification.Builder(this,"game")
          .setSmallIcon(android.R.drawable.stat_sys_upload_done).setOngoing(true)
          .setContentTitle("AlexB · 游戏房间").setContentText("房间连接已开启，点按返回大厅")
          .setContentIntent(open).addAction(new Notification.Action.Builder(null,"断开",stop).build()).build());
        site=Site.parse(intent.getStringExtra("site"));
        if(site==null){shutdown("无效站点");return START_NOT_STICKY;}
        final KeyPair pair=next;next=null;
        jobs.execute(()->{
            try{if(!ended)connect(pair,new JSONObject(intent.getStringExtra("settings")));}
            catch(Exception|LinkageError e){android.util.Log.e("AlexB","WireGuard "+e.getClass().getSimpleName());shutdown("无法启动专网，请检查 VPN 权限并重试");}
        });
        return START_NOT_STICKY;
    }

    private void connect(KeyPair pair,JSONObject req)throws Exception{
        int room=req.getInt("room"),slot=req.getInt("slot");
        if(req.getString("site")==null||!req.getString("site").equals(site)||req.getString("wgHost").isEmpty()||req.getInt("wgPort")<1||req.getInt("wgPort")>65535)throw new IOException();
        ticket=req.getString("ticket");
        if(room<1||room>254||slot<2||slot>9||!ticket.matches("[a-f0-9]{48}")||!pair.getPublicKey().toHex().equals(req.getString("key")))throw new IOException();
        boolean mesh=req.optBoolean("mesh");
        String prefix="10.77."+room+".";
        String server=Key.fromHex(req.getString("server")).toBase64();
        local=new DatagramSocket(0,InetAddress.getByName("127.0.0.1"));
        try{
            uplink=new DatagramSocket();
            uplink.connect(InetAddress.getByName(req.getString("wgHost")),req.getInt("wgPort"));
        }catch(IOException e){if(uplink!=null)uplink.close();uplink=null;preferBackup=true;}
        String conf="[Interface]\nPrivateKey = "+pair.getPrivateKey().toBase64()+
            "\nAddress = "+prefix+slot+"/32\nMTU = 1380\n[Peer]\nPublicKey = "+server+
            "\nAllowedIPs = "+prefix+(mesh||slot==2?"0/28":"2/32")+
            "\nEndpoint = 127.0.0.1:"+local.getLocalPort()+"\nPersistentKeepalive = 15\n";
        Config cfg=Config.parse(new ByteArrayInputStream(conf.getBytes(StandardCharsets.US_ASCII)));
        backend=new GoBackend(this);
        if(ended){local.close();if(uplink!=null)uplink.close();return;}
        new Thread(()->pump(false),"AlexB-transport").start();
        if(uplink!=null)new Thread(()->pump(true),"AlexB-receiver").start();
        if(backend.setState(this,State.UP,cfg)!=State.UP)throw new IOException();
        if(ended)return;
        String protocol=req.getString("protocol");
        gameIP=InetAddress.getByName(prefix+slot);
        gamePort=req.getInt("port");
        gameProtocol=protocol;
        String mode=req.optString("lanMode"),group=req.optString("lanGroup");
        int port=req.optInt("lanPort");
        boolean generic=mesh&&RoomLan.allowed(mode,group,port,gamePort);
        if((mesh||slot!=2) && (protocol.contains("UDP")||generic)){
            synchronized(this){
                if(ended)return;
                for(int other=2;other<=(mesh?9:2);other++){
                    if(other==slot)continue;
                    LanDiscovery p=new LanDiscovery(prefix+other,gamePort,protocol.contains("TCP"),!generic&&req.optBoolean("mindustry"),other);
                    if(p.start(false,port))proxies.add(p);
                }
                if(!proxies.isEmpty()){
                    discovery=proxies.get(0);
                    discovery.listen(proxies.toArray(new LanDiscovery[0]));
                    try {
                        android.net.wifi.WifiManager wifi=getApplicationContext().getSystemService(android.net.wifi.WifiManager.class);
                        multicastLock=wifi.createMulticastLock("AlexB:Discovery");
                        multicastLock.setReferenceCounted(false);
                        multicastLock.acquire();
                    }catch(RuntimeException ignored){}
                    if(generic){
                        try{
                            lan=new RoomLan(prefix,slot,gamePort,protocol.contains("UDP"),mode,group,port,proxies);
                            lan.start();
                        }catch(IOException|RuntimeException ex){
                            if(lan!=null)lan.close();
                            lan=null;
                            lanFailure="搜房通道不可用，请使用队友连接地址";
                        }
                    }
                }
            }
        }
        synchronized(this){
            if(ended)return;
            active=pair.getPublicKey().toHex();
            lastOK=SystemClock.elapsedRealtime();
            trackRoutes();
            if(preferBackup)retry(0);
        }
        new Thread(this::watch,"AlexB-room").start();
    }

    private void deliver(byte[] data,int size){
        SocketAddress to=internal;
        if(ended||to==null||size>1600)return;
        try{local.send(new DatagramPacket(data,size,to));}catch(IOException ignored){}
    }
    private void pump(boolean inbound){
        byte[] buf=new byte[2048];
        DatagramSocket socket=inbound?uplink:local;
        while(!ended){
            DatagramPacket packet=new DatagramPacket(buf,buf.length);
            try{
                socket.receive(packet);
                int n=packet.getLength();
                if(n<32||n>1600)continue;
                if(inbound){if(!fallback)deliver(buf,n);continue;}
                if(internal==null)internal=packet.getSocketAddress();
                if(!internal.equals(packet.getSocketAddress()))continue;
                WebSocket ws=backup;
                if(fallback){
                    if(ws!=null&&ws.queueSize()<1048576&&!ws.send(ByteString.of(buf,0,n)))lost(ws);
                }else if(uplink!=null&&!uplink.isClosed()) uplink.send(new DatagramPacket(buf,n,uplink.getRemoteSocketAddress()));
            }catch(IOException e){if(socket.isClosed())return;retry(0);if(inbound)return;}
        }
    }
    private void trackRoutes(){
        // Observe physical changes, not our own VPN appearing as a default network.
        manager=getSystemService(ConnectivityManager.class);
        routes=new ConnectivityManager.NetworkCallback(){
            private boolean initial=true;
            @Override public void onAvailable(Network network){
                if(initial){initial=false;return;}
                handover();
            }
            @Override public void onLost(Network network){initial=false;handover();}
        };
        try{
            manager.registerNetworkCallback(new NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build(),routes);
        }catch(RuntimeException ex){routes=null;}
    }
    private synchronized void handover(){
        if(ended)return;
        generation++;
        WebSocket old=backup;backup=null;fallback=false;
        if(old!=null)old.cancel();
        if(pending!=null)pending.cancel(false);
        pending=null;attempts=0;
        http.connectionPool().evictAll();
        retry(450);
    }
    private synchronized void retry(long delay){
        if(ended||backup!=null||pending!=null)return;
        preferBackup=true;recovering=true;
        final int epoch=generation;
        pending=repair.schedule(()->{
            synchronized(GameNetwork.this){
                if(ended||epoch!=generation)return;
                pending=null;
                startBackup();
            }
        },delay,TimeUnit.MILLISECONDS);
    }
    private synchronized void lost(WebSocket ws){
        if(ended||ws!=backup)return;
        backup=null;fallback=false;
        ws.cancel();
        retry(Math.min(12000,500L<<Math.min(attempts++,5)));
    }
    private synchronized void startBackup(){
        if(backup!=null||ended)return;
        backup=http.newWebSocket(new Request.Builder().url(Site.socket(site))
            .header("X-Alexb-Network",ticket).build(),new WebSocketListener(){
            @Override public void onOpen(WebSocket ws,Response r){
                synchronized(GameNetwork.this){
                    if(ended||ws!=backup){ws.cancel();return;}
                    fallback=true;recovering=false;attempts=0;
                }
            }
            @Override public void onMessage(WebSocket ws,ByteString data){if(ws==backup&&data.size()<=1600)deliver(data.toByteArray(),data.size());}
            @Override public void onFailure(WebSocket ws,Throwable ex,Response r){lost(ws);}
            @Override public void onClosing(WebSocket ws,int code,String reason){lost(ws);}
            @Override public void onClosed(WebSocket ws,int code,String reason){lost(ws);}
        });
    }
    // Check for an existing binding on the VPN address, never a loopback
    // mapping. Do not connect, send game data or keep a listening socket.
    private String portUse(){
        InetSocketAddress target=new InetSocketAddress(gameIP,gamePort);
        boolean tcp=false,udp=false;
        if(gameProtocol.contains("TCP")){
            try(Socket s=new Socket()){s.setReuseAddress(false);s.bind(target);}
            catch(BindException e){tcp=true;}
            catch(IOException|RuntimeException e){return null;}
        }
        if(gameProtocol.contains("UDP")){
            try(DatagramSocket s=new DatagramSocket(null)){s.setReuseAddress(false);s.bind(target);}
            catch(BindException e){udp=true;}
            catch(IOException|RuntimeException e){return null;}
        }
        return tcp?(udp?"TCP+UDP":"TCP"):(udp?"UDP":"");
    }
    private void watch(){
        boolean online=false;
        while(!ended){
            try{Thread.sleep(online&&(lan==null||!lan.samePort)?6000:2000);}catch(InterruptedException e){return;}
            if(ended)return;
            try{
                String listening=portUse();
                String payload=new JSONObject().put("ticket",ticket)
                    .put("listening",listening)
                    .put("clientOpen",clientOpen).toString();
                Request r=new Request.Builder().url(site+"/api/networkCheck").post(RequestBody.create(MediaType.get("application/json"),payload.getBytes(StandardCharsets.UTF_8))).build();
                try(Response res=http.newCall(r).execute()){
                    if(res.isSuccessful()){
                        JSONObject state=new JSONObject(res.body().string());
                        if(!state.getBoolean("active")){shutdown("房间连接已结束或已在其他设备连接");return;}
                        online=state.getBoolean("online");
                        if(lan!=null)lan.update(listening!=null&&listening.contains("UDP"),online&&state.optBoolean("peerHosting"));
                        if(!preferBackup&&state.optLong("idleMs")>=30000)retry(0);
                        if(online)lastOK=SystemClock.elapsedRealtime();
                    }
                }
            }catch(Exception ignored){}
            long age=SystemClock.elapsedRealtime()-lastOK;
            if(age>4000)retry(0);
            if(age>300000){shutdown("网络中断超过 5 分钟，请重新连接");return;}
        }
    }
}


