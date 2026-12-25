using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Linq;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

partial class Lobby
{
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    Process wire;
    // The helper has one line-oriented stdin/stdout stream. Multiple WebView
    // requests may arrive while a previous command is awaiting its response.
    readonly System.Threading.SemaphoreSlim wireQueue = new System.Threading.SemaphoreSlim(1,1);
    int wireEpoch;
    string wireKey;
    sealed class WireRequest
    {
        public string cmd {get;set;}
        public string id {get;set;}
        public string key {get;set;}
        public string ticket {get;set;}
        public string site {get;set;}
        public string wgHost {get;set;}
        public string protocol {get;set;}
        public int port {get;set;}
        public int lanPort {get;set;}
        public string lanMode {get;set;}
        public string lanGroup {get;set;}
        public int wgPort {get;set;}
        public bool mesh {get;set;}
        public int slot {get;set;}
    }
    void StopWire(bool cancelQueued=true)
    {
        if(cancelQueued) wireEpoch++;
        var p=wire;
        wire=null;
        wireKey=null;
        if(p==null)return;
        try { p.StandardInput.Close(); }catch(IOException){}
        p.Dispose();
    }
    async Task<string> Line(Process p)
    {
        var line=p.StandardOutput.ReadLineAsync();
        if(await Task.WhenAny(line,Task.Delay(8000))!=line) throw new IOException();
        return await line;
    }
    async void WireMessage(object sender,CoreWebView2WebMessageReceivedEventArgs e)
    {
        if(!AlexB.CanUseNative(site,e.Source)||!AlexB.CanUseNative(site,Core.Source))return;
        WireRequest m;
        string input;
        try {
            input=e.TryGetWebMessageAsString();
            if(input==null||input.Length>1500)return;
            m=json.Deserialize<WireRequest>(input);
        } catch {return;}
        if(m==null||m.id==null||m.id.Length>80)return;
        if(m.cmd=="stop"){StopWire();return;}
        int epoch=wireEpoch;
        await wireQueue.WaitAsync();
        string error="",result="";
        try {
            if(IsDisposed||!AlexB.CanUseNative(site,Core.Source))return;
            if(epoch!=wireEpoch) error="连接已取消";
            else if(m.cmd=="prepare"){
                StopWire(false);
                string path=Path.Combine(AlexB.Folder,"AlexB-network-v1.0.exe");
                var bytes=AlexB.Resource("alexb-edge.exe");
                if(!File.Exists(path)||!File.ReadAllBytes(path).SequenceEqual(bytes))
                    File.WriteAllBytes(path,bytes);
                wire=Process.Start(new ProcessStartInfo(path){
                    UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
                    RedirectStandardOutput=true,StandardOutputEncoding=Encoding.UTF8
                });
                result=await Line(wire);
                if(epoch!=wireEpoch||result==null||result.Length!=64)throw new IOException();
                wireKey=result;
            }
            else if(m.cmd=="start"&&wire!=null&&wireKey==m.key&&m.site==site&&!String.IsNullOrWhiteSpace(m.wgHost)&&m.wgPort>0&&m.wgPort<=65535&&m.port>0&&m.port<=65535){
                // Native consent for this exact local socket, only on the selected lobby.
                if(m.slot==2||m.mesh){
                    var confirmed=await AskHost(m);
                    if(!confirmed){StopWire();error="已取消本机端口共享";}
                }
                if(error==""&&wire!=null){
                    wire.StandardInput.WriteLine(input);
                    wire.StandardInput.Flush();
                    string reply=await Line(wire);
                    if(reply!="ready"){error=reply??"无法启动游戏专网";StopWire();}
                    else result="ready";
                }
            }else if((m.cmd=="ports"||m.cmd=="localPort"||m.cmd=="discovery"||m.cmd=="health")&&wire!=null&&!wire.HasExited){
                wire.StandardInput.WriteLine(m.cmd);
                wire.StandardInput.Flush();
                result=await Line(wire);
            }else if(m.cmd=="status"){
                result=wire!=null&&!wire.HasExited?wireKey:"";
            }else error="请重新连接专网";
        }catch(Exception){
            StopWire();error="组网进程未启动，请退出旧版后重试";
        }finally{wireQueue.Release();}
        if(!IsDisposed&&AlexB.CanUseNative(site,Core.Source))
           Core.PostWebMessageAsJson(json.Serialize(new {id=m.id,result=result,error=error}));
    }
    Task<bool> AskHost(WireRequest m)
    {
        var result=new TaskCompletionSource<bool>();
        BeginInvoke(new Action(()=>{
            string lan="";
            if(m.lanMode=="arc")lan="\n局域网搜房使用组播 227.2.7.7:20151。";
            else if(!String.IsNullOrEmpty(m.lanMode)&&m.lanMode!="off"){
                bool announce=m.lanMode=="announce"||m.lanMode=="java"||m.lanMode=="terraria";
                string group=String.IsNullOrEmpty(m.lanGroup)?"广播":"组播 "+m.lanGroup;
                int target=m.lanMode=="bedrock"?m.port:m.lanPort;
                lan="\n同房转发本机 "+group+" UDP "+m.lanPort+(announce?" 的游戏公告。":" 的搜房请求和回复。")+
                    "\n队友发来的"+(announce?"公告":"查询")+"会送到本机 UDP "+target+"，请确认这是游戏的发现端口。";
            }
            bool ok=MessageBox.Show(this,site+"\n允许本房间的成员连接这台电脑的游戏端口 "+m.port+" ("+m.protocol+")？"+lan+"\n请确认该端口属于你正在主持的游戏。退出房间或关闭 AlexB 后停止共享。",
                "AlexB · 确认游戏端口",MessageBoxButtons.OKCancel,MessageBoxIcon.Information)==DialogResult.OK;
            result.SetResult(ok);
        }));
        return result.Task;
    }
}
