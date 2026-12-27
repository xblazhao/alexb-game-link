// Built only by windows-build.ps1 -SmokeTest. All profiles and site files stay in .sdk.
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// Smoke build only. A deterministic in-memory page exercises the WebView2
// origin checks and the embedded helper without opening a network tunnel.
partial class Lobby
{
    internal bool OfflineFixture;
    internal Process Helper { get { return wire; } }
    partial void ConfigureFixture(CoreWebView2Environment environment)
    {
        if (!OfflineFixture) return;
        Core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
        Core.WebResourceRequested += (s,e) => {
            var html = "<!doctype html><body>Offline bridge test<script>" +
                       "window.replies={};chrome.webview.addEventListener('message',e=>replies[e.data.id]=e.data);" +
                       "window.send=(cmd,id)=>chrome.webview.postMessage(JSON.stringify({cmd,id}));</script>";
            e.Response = environment.CreateWebResourceResponse(
                new MemoryStream(Encoding.UTF8.GetBytes(html)),200,"OK","Content-Type: text/html; charset=utf-8");
        };
    }
}

class WindowsSmoke
{
    [STAThread]
    static int Main()
    {
        try
        {
            Application.EnableVisualStyles();
            AppDomain.CurrentDomain.AssemblyResolve += AlexB.SdkAssembly;
            AlexB.PrepareLoader(AlexB.Folder);
            return Run();
        }
        catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
    }

    static void Assert(bool result, string description)
    {
        if (!result) throw new Exception("Failed: " + description);
        Console.WriteLine("OK: " + description);
    }

    static async Task<CoreWebView2> Ready(Form form)
    {
        var edge = form.Controls.OfType<WebView2>().Single();
        for (int n = 0; n < 80; n++)
        {
            await Task.Delay(125);
            var core = edge.CoreWebView2;
            if (core != null && await core.ExecuteScriptAsync(
                "String(document.readyState==='complete' && document.body.innerText.length>0)") == "\"true\"")
                return core;
        }
        throw new TimeoutException("No content in embedded view");
    }

    static int Run()
    {
        var site = "http://127.0.0.1:8787";
        string normalized;
        CoreWebView2Environment.SetLoaderDllFolderPath(AlexB.Folder);
        if (Environment.GetCommandLineArgs().Contains("--login-migration")) {
            CheckHttpCookie();
            return 0;
        }
        Assert(!AlexB.TrySite("ftp://evil.example", out normalized) &&
               !AlexB.TrySite("https://test@example.org/", out normalized) &&
               !AlexB.TrySite("https://example.org/app", out normalized) &&
               !AlexB.TrySite("https://example.org:0", out normalized), "Reject unsafe endpoints");
        Assert(AlexB.TrySite("https://play.example.org/", out normalized) &&
               AlexB.TrySite("http://192.168.1.24:8787/", out normalized) && normalized == "http://192.168.1.24:8787" &&
               AlexB.TrySite(site,out normalized) && normalized == site, "Preserve safe endpoints");
        Assert(AlexB.CanUseNative("https://play.example.org", "https://play.example.org/room") &&
               !AlexB.CanUseNative("https://play.example.org", "http://play.example.org/") &&
               AlexB.CanUseNative("http://play.example.org", "http://play.example.org/") &&
               !AlexB.CanUseNative("https://play.example.org", "https://evil.example/") &&
               !AlexB.CanUseNative("https://play.example.org/room", "https://play.example.org/room"),
               "Native bridge restricted to selected HTTP/HTTPS origin");
        string profile = Path.Combine(AlexB.Folder, "profile");
        Exception failure = null;
        using (var form = new SitePicker(profile,null,false,"") {Opacity = 0, ShowInTaskbar = false})
        {
            form.Shown += async (s,e) => {
                try
                {
                    var browser = await Ready(form);
                    Assert(await browser.ExecuteScriptAsync("document.forms[0].elements.mode.value") == "\"cloud\"" &&
                           await browser.ExecuteScriptAsync("document.querySelector('input[type=url]').value") == "\"http://43.143.74.162:8989\"" &&
                           await browser.ExecuteScriptAsync("document.querySelector('header span').textContent.includes('V1.3')") == "true",
                        "First install selects and pre-fills the default site with V1.3");
                }
                catch(Exception ex) { failure = ex; }
                finally { form.Close(); }
            };
            form.ShowDialog();
            if (failure != null) throw failure;
        }
        File.WriteAllText(AlexB.SiteFile,site);
        File.WriteAllText(AlexB.Installed, "fake version 1");
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        string shortcut = Path.Combine(AlexB.Folder, "AlexB.lnk");
        dynamic legacy = shell.CreateShortcut(shortcut);
        legacy.TargetPath = AlexB.Installed;
        legacy.Save();
        using (var form = new SitePicker(profile,site,true,"") {Opacity = 0, ShowInTaskbar = false})
        {
            form.Shown += async (s,e) => {
                try
                {
                    var browser = await Ready(form);
                    await Task.Delay(250);
                    using (var image = File.Create(Path.Combine(AlexB.Folder, "picker.png")))
                        await browser.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,image);
                    Assert(await browser.ExecuteScriptAsync("document.forms[0].elements.mode.value") == "\"custom\"" &&
                           await browser.ExecuteScriptAsync("document.querySelector('input[type=url]').value") == "\""+site+"\"",
                        "Existing custom site stays selected during upgrade");
                    await browser.ExecuteScriptAsync("chrome.webview.postMessage('http://example.org/path')");
                    await Task.Delay(200);
                    Assert(await browser.ExecuteScriptAsync("document.querySelector('#status').innerText.length > 0")=="true",
                        "Picker refuses path");
                    await browser.ExecuteScriptAsync("document.querySelector('input[type=url]').value='http://play.example.org:8787'; document.querySelector('input[type=url]').dispatchEvent(new Event('input')); document.querySelector('button').click()");
                    await Task.Delay(800);
                    if (form.Visible) throw new TimeoutException("Settings not submitted");
                }
                catch(Exception ex) { failure = ex; form.Close(); }
            };
            var result = form.ShowDialog();
            if (failure != null) throw failure;
            Assert(result == DialogResult.OK && File.ReadAllText(AlexB.SiteFile) == "http://play.example.org:8787" &&
                   File.ReadAllText(AlexB.SiteFile+".bak")==site,"Host-provided HTTP site saved, previous origin backed up");
        }
        Desktop.SaveShortcut(AlexB.Folder);
        dynamic upgraded = shell.CreateShortcut(shortcut);
        Assert(upgraded.TargetPath == AlexB.Installed &&
               upgraded.WorkingDirectory == AlexB.Folder &&
               File.ReadAllBytes(Application.ExecutablePath).SequenceEqual(File.ReadAllBytes(AlexB.Installed)),
               "Version 1 executable replaced, desktop shortcut points to new executable");

        var local = new TcpListener(IPAddress.Loopback,0);
        local.Start();
        string url = "http://127.0.0.1:" + ((IPEndPoint)local.LocalEndpoint).Port;
        var fixture = Task.Run(async () => {
            using (var client = await local.AcceptTcpClientAsync())
            using (var stream = client.GetStream())
            {
                var reader = new StreamReader(stream);
                while (!String.IsNullOrEmpty(await reader.ReadLineAsync())) {}
                var bytes = Encoding.UTF8.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nConnection: close\r\n\r\n" +
                    "<!doctype html><a href='alexb://settings'>Options</a>");
                await stream.WriteAsync(bytes, 0, bytes.Length);
            }
            local.Stop();
        });
        using (var form = new Lobby(profile,url) {Opacity = 0, ShowInTaskbar = false})
        {
            form.Shown += async (s,e) => {
                try
                {
                    var browser = await Ready(form);
                    await fixture;
                    Assert(browser.Settings.UserAgent.Contains("AlexB/1.3 Windows AlexBCap/11") && form.Text.Contains("127.0.0.1"),
                        "Embedded app identifies client and current site");
                    await browser.ExecuteScriptAsync("document.querySelector('a').click()");
                    for (int n=0; n<40; n++)
                    {
                        await Task.Delay(75);
                        var picker = Application.OpenForms.OfType<SitePicker>().FirstOrDefault();
                        if (picker != null) { picker.Close(); Console.WriteLine("OK: alexb://settings"); return; }
                    }
                    throw new Exception("No site picker");
                }
                catch(Exception ex) { failure = ex; }
                finally { form.Close(); }
            };
            Application.Run(form);
            if (failure != null) throw failure;
        }
        CheckLocalWire(profile);
        if (Environment.GetCommandLineArgs().Contains("--cloud"))
        {
            using (var form = new Desktop("Test",540,460) { Opacity = 0, ShowInTaskbar = false })
            using (var lobby = new Lobby(profile, "https://127.0.0.1"))
            {
                form.Shown += async (s,e) => {
                    try
                    {
                        var browser = form.Controls.OfType<WebView2>().Single();
                        var env = await CoreWebView2Environment.CreateAsync(null,profile);
                        await browser.EnsureCoreWebView2Async(env);
                        var core = browser.CoreWebView2;
                        core.ServerCertificateErrorDetected += lobby.CheckCertificate;
                        core.Settings.IsScriptEnabled = false;
                        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
                        core.WebResourceRequested += (sender,a) => {
                            if (a.Request.Uri != "https://127.0.0.1" + "/")
                                a.Response = env.CreateWebResourceResponse(null,204,"No Content","");
                        };
                        var result = new TaskCompletionSource<int>();
                        core.NavigationCompleted += (sender,a) => {
                            if (!a.IsSuccess) Console.WriteLine("TLS error " + a.WebErrorStatus);
                            result.TrySetResult(a.HttpStatusCode);
                        };
                        core.Navigate("https://127.0.0.1");
                        await Task.WhenAny(result.Task,Task.Delay(10000));
                        Assert(result.Task.IsCompleted && result.Task.Result==200,"WebView2 cloud homepage HTTP 200");
                    }
                    catch(Exception ex) { failure = ex; }
                    finally { form.Close(); }
                };
                Application.Run(form);
                if (failure != null) throw failure;
            }
        }
        if (Environment.GetCommandLineArgs().Contains("--guest")) RunGuest(profile);
        return 0;
    }

    static void CheckLocalWire(string profile)
    {
        Exception failure=null;
        using(var form = new Lobby(profile,"https://127.0.0.1"){Opacity=0,ShowInTaskbar=false,OfflineFixture=true})
        {
            form.Shown+=async (s,e)=>{
                try {
                    var web=await Ready(form);
                    await web.ExecuteScriptAsync("send('prepare','a');send('status','b')");
                    for(int i=0;i<80;i++){
                        if(await web.ExecuteScriptAsync("!!(replies.a && replies.b)")=="true")break;
                        await Task.Delay(50);
                    }
                    Assert(await web.ExecuteScriptAsync("!!(replies.a && /^[a-f0-9]{64}$/.test(replies.a.result))")=="true",
                           "Embedded network process starts, ready for local configuration");
                    Assert(await web.ExecuteScriptAsync("!!replies.b")=="true","Bridge always replies to concurrent requests");
                    await web.ExecuteScriptAsync("send('status','c')");
                    for(int i=0;i<40;i++){
                        if(await web.ExecuteScriptAsync("!!replies.c")=="true")break;
                        await Task.Delay(50);
                    }
                    Assert(await web.ExecuteScriptAsync("replies.c.result===replies.a.result")=="true","Bridge status identifies current helper");
                    using(var child=Process.GetProcessById(form.Helper.Id)){
                        await web.ExecuteScriptAsync("send('stop','d')");
                        Assert(await Task.Run(()=>child.WaitForExit(3500)), "Stopping the tunnel terminates the child process");
                    }
                } catch(Exception ex){ failure=ex; }
                finally{ form.Close(); }
            };
            Application.Run(form);
            if(failure!=null)throw failure;
        }
    }

    // Run via tests/login-migration.mjs with an isolated Node/SQLite test server.
    static void CheckHttpCookie()
    {
        int port = Int32.Parse(Environment.GetEnvironmentVariable("ALEXB_FIXTURE_PORT"));
        string origin = "http://alexb-migration.test:" + port;
        string password = Guid.Parse(Environment.GetEnvironmentVariable("ALEXB_FIXTURE_PASSWORD")).ToString();
        string profile = Path.Combine(AlexB.Folder, "migration-profile");
        Exception failure = null;
        using (var form = new Lobby(profile, origin) { Opacity=0, ShowInTaskbar=false })
        {
            form.Shown += async (s,e) => {
                try {
                    var web = await Ready(form);
                    Assert(web.Source == origin + "/" && await web.ExecuteScriptAsync("isSecureContext") == "false",
                        "WebView2 non-loopback HTTP site");
                    var manager = web.CookieManager;
                    var retired = manager.CreateCookie("alex", "retired", "alexb-migration.test", "/");
                    retired.IsSecure = true;
                    retired.IsHttpOnly = true;
                    manager.AddOrUpdateCookie(retired);
                    Assert((await manager.GetCookiesAsync("https://alexb-migration.test/")).Any(c=>c.Name=="alex" && c.IsSecure),
                        "Legacy Secure cookie present");
                    await WaitForView(web, "!!document.querySelector('#pw')");
                    await web.ExecuteScriptAsync("for(const [sel,v] of [['[autocomplete=username]','admin'],['#pw','" + password + "']]){const el=document.querySelector(sel);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}))}");
                    await WaitButton(web,"进入大厅");
                    await WaitForView(web, "!!document.querySelector('.topbar button.person')");
                    Assert((await manager.GetCookiesAsync(origin+"/")).Any(c=>c.Name=="alexb_http_"+port && c.IsHttpOnly && !c.IsSecure),
                        "WebView2 HTTP login with legacy Secure cookie");
                    await web.ExecuteScriptAsync("Array.from(document.querySelectorAll('.topbar nav button')).find(b=>b.textContent.includes('好友与消息')).click()");
                    await WaitForView(web, "!!document.querySelector('.social-page')");
                    await web.ExecuteScriptAsync("document.querySelectorAll('.social-tabs button')[1].click()");
                    await WaitForView(web, "document.querySelectorAll('.privacy-settings select').length===2");
                    Console.WriteLine("OK: WebView2 V1.3 friends, messages and privacy settings");
                    await web.ExecuteScriptAsync("document.querySelector('.topbar nav button').click()");
                    await WaitForView(web, "!!document.querySelector('.channel')");
                    await web.ExecuteScriptAsync("window.beforeReload=true");
                    web.Reload();
                    await WaitForView(web, "!window.beforeReload && !!document.querySelector('.topbar button.person')");
                    await WaitButton(web, "创建房间");
                    await WaitForView(web, "document.querySelectorAll('.segments button').length===2");
                    Assert(await web.ExecuteScriptAsync("Array.from(document.querySelectorAll('.segments button'),b=>b.textContent.trim()).join(',')==='异地联机,服务器模式'")=="true",
                        "Exactly two room modes");
                    await WaitButton(web, "服务器模式");
                    await web.ExecuteScriptAsync("const passField=document.querySelector('.sheet input[type=password]');passField.value='test123';passField.dispatchEvent(new Event('input',{bubbles:true}))");
                    await WaitButton(web, "创建并进入");
                    await WaitForView(web, "!!document.querySelector('.room-chat')");
                    await web.ExecuteScriptAsync("const input=document.querySelector('#room-chat-input');input.value='Windows 原生聊天测试';input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.chat-compose').requestSubmit()");
                    await WaitForView(web, "Array.from(document.querySelectorAll('.chat-text')).some(p=>p.textContent==='Windows 原生聊天测试')");
                    Assert(await web.ExecuteScriptAsync("document.querySelector('.chat-file').accept==='image/png,image/jpeg,image/webp'")=="true", "WebView2 room text chat and image input");
                    string chatImage=Path.Combine(AlexB.Folder,"chat-test.png");
                    using(var bitmap=new System.Drawing.Bitmap(24,24))
                        bitmap.Save(chatImage,System.Drawing.Imaging.ImageFormat.Png);
                    var json=new System.Web.Script.Serialization.JavaScriptSerializer();
                    var document=json.Deserialize<Dictionary<string,object>>(await web.CallDevToolsProtocolMethodAsync("DOM.getDocument","{}"));
                    var root=(Dictionary<string,object>)document["root"];
                    var input=json.Deserialize<Dictionary<string,object>>(await web.CallDevToolsProtocolMethodAsync("DOM.querySelector",json.Serialize(new{nodeId=root["nodeId"],selector=".chat-file"})));
                    await web.CallDevToolsProtocolMethodAsync("DOM.setFileInputFiles",json.Serialize(new{nodeId=input["nodeId"],files=new[]{chatImage}}));
                    await WaitForView(web,"!!document.querySelector('.chat-preview img')");
                    await web.ExecuteScriptAsync("document.querySelector('.chat-compose').requestSubmit()");
                    await WaitForView(web,"!!document.querySelector('.chat-message img') && document.querySelector('.chat-message img').naturalWidth===24");
                    Console.WriteLine("OK: WebView2 compressed image upload and authenticated image rendering");
                    await WaitForView(web, "document.body.innerText.includes('长期保留') && !document.body.innerText.includes('续至')");
                    await WaitButton(web, "返回大厅");
                    await WaitForView(web, "!!document.querySelector('article [aria-label=服务器模式]') && !!document.querySelector('article [aria-label=需要密码]')");
                    await WaitButton(web, "回到房间");
                    await WaitButton(web, "解散房间");
                    await WaitButton(web, "确认");
                    await WaitForView(web, "!!document.querySelector('.channel') && !document.querySelector('article')");
                    Console.WriteLine("OK: WebView2 protected persistent room, server icon and manual close");
                    await web.ExecuteScriptAsync("document.querySelector('.topbar button.person').click()");
                    await WaitButton(web, "退出登录");
                    await WaitForView(web, "!!document.querySelector('#pw')");
                    Assert(!(await manager.GetCookiesAsync(origin+"/")).Any(c=>c.Name=="alexb_http_"+port),
                        "WebView2 reload and logout");
                } catch(Exception ex) { failure=ex; }
                finally { form.Close(); }
            };
            Application.Run(form);
        }
        if(failure!=null)throw failure;
    }

    static async Task WaitForView(CoreWebView2 web, string condition)
    {
        for(int n=0;n<100;n++){
            if(await web.ExecuteScriptAsync(condition)=="true")return;
            await Task.Delay(75);
        }
        throw new TimeoutException("Missing WebView2 state: "+condition+" "+await web.ExecuteScriptAsync("document.querySelector('.alert')?.textContent"));
    }

    // Optional integration test against a designated test room with an echo fixture.
    static void RunGuest(string profile)
    {
        Exception failure=null;
        using (var form=new Lobby(profile,"https://127.0.0.1"){Opacity=0,ShowInTaskbar=false})
        {
            form.Shown+=async(s,e)=>{
                try{
                    var web=await Ready(form);
                    var creds=Environment.GetEnvironmentVariable("ALEXB_TEST_LOGIN");
                    var code=Environment.GetEnvironmentVariable("ALEXB_TEST_CODE");
                    if(!System.Text.RegularExpressions.Regex.IsMatch(code,"^[0-9]{6}$"))throw new Exception("Test room code required");
                    var json=new System.Web.Script.Serialization.JavaScriptSerializer();
                    await web.ExecuteScriptAsync("(async()=>{let c=JSON.parse("+json.Serialize(creds)+");let r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(c)});if(r.ok)location.href='/join/'+ '"+Environment.GetEnvironmentVariable("ALEXB_TEST_ROOM")+"' +'/"+code+"'})()");
                    await WaitButton(web,"确认加入");
                    await WaitButton(web,"加入对局");
                    await WaitButton(web,"知道了");
                    await Task.Delay(500);
                    using(var image=File.Create(Path.Combine(AlexB.Folder,"guest.png")))await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,image);
                    int mapped=int.Parse(await web.ExecuteScriptAsync("document.querySelector('.connect .peer-row button').textContent.trim().split(':')[1] * 1"));
                    Assert(mapped!=6567,"Game port reserved for the game");
                    await Task.Run(()=>{
                        byte[] data=Encoding.ASCII.GetBytes("alexb-android-guest-check");
                        using(var c=new TcpClient("127.0.0.1",mapped)){
                            c.ReceiveTimeout=6000;
                            c.GetStream().Write(data,0,data.Length);
                            Assert(data.SequenceEqual(new BinaryReader(c.GetStream()).ReadBytes(data.Length)),"Windows to Android TCP");
                        }
                        using(var u=new UdpClient("127.0.0.1",mapped)){
                            u.Client.ReceiveTimeout=6000;
                            u.Send(data,data.Length);IPEndPoint source=null;
                            Assert(data.SequenceEqual(u.Receive(ref source)),"Windows to Android UDP");
                        }
                    });
                    await WaitButton(web,"退出房间");await WaitButton(web,"确认");await Task.Delay(1200);
                    await web.ExecuteScriptAsync("fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})");
                    await Task.Delay(600);
                }catch(Exception ex){failure=ex;}
                finally{form.Close();}
            };
            Application.Run(form);
            if(failure!=null)throw failure;
        }
    }
    static async Task WaitButton(CoreWebView2 web,string label){
        for(int i=0;i<130;i++){
            await Task.Delay(225);
            var ok=await web.ExecuteScriptAsync("(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='"+label+"'&&!b.disabled);if(!b)return false;b.click();return true})()");
            if(ok=="true"){Console.WriteLine("OK "+label);return;}
        }
        throw new TimeoutException("Missing "+label+" "+await web.ExecuteScriptAsync("document.querySelector('.alert')?.textContent"));
    }
}
