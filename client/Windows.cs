using System;
using System.IO;
using System.Drawing;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.Windows.Forms;
using System.Diagnostics;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("AlexB 对战平台")]
[assembly: AssemblyVersion("2.7.1.0")]

static class AlexB
{
    internal const string Cloud = "https://selfhost.example.invalid:8989";
#if SMOKE_TEST
    internal static readonly string Folder = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "AlexB");
#else
    internal static readonly string Folder = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AlexB");
#endif
    internal static readonly string SiteFile = Path.Combine(Folder, "site.txt");
    internal static readonly string Installed = Path.Combine(Folder, "AlexB.exe");

    internal static byte[] Resource(string name)
    {
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using (var buffer = new MemoryStream())
        {
            stream.CopyTo(buffer);
            return buffer.ToArray();
        }
    }

    internal static void PrepareLoader(string path)
    {
        Directory.CreateDirectory(path);
        foreach (var name in new [] {"WebView2Loader.dll", "WebView2-license.txt"})
        {
            var file = Path.Combine(path, name);
            var bytes = Resource(name);
            if (!File.Exists(file) || !bytes.SequenceEqual(File.ReadAllBytes(file)))
                File.WriteAllBytes(file, bytes);
        }
    }

    internal static Assembly SdkAssembly(object sender, ResolveEventArgs e)
    {
        var name = new AssemblyName(e.Name).Name;
        return name == "Microsoft.Web.WebView2.Core" || name == "Microsoft.Web.WebView2.WinForms"
            ? Assembly.Load(Resource(name + ".dll")) : null;
    }

    [STAThread]
    public static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        AppDomain.CurrentDomain.AssemblyResolve += SdkAssembly;
        try
        {
            var loader = Path.Combine(Folder, "WebView2-1.0.4402.50");
            PrepareLoader(loader);
            Desktop.Start(loader);
        }
        catch(Exception ex)
        {
            MessageBox.Show("无法启动 AlexB。\n" + ex.Message, "AlexB", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    internal static bool TrySite(string input, out string origin)
    {
        origin = null;
        Uri uri;
        if (!Uri.TryCreate(input, UriKind.Absolute, out uri) ||
            uri.UserInfo.Length > 0 || uri.Port == 0 || uri.PathAndQuery != "/" ||
            uri.Fragment.Length > 0 || input.Contains("\\") ||
            !(uri.Scheme == "https" || (uri.Scheme == "http" &&
              (uri.Host == "localhost" || uri.Host == "127.0.0.1" || uri.Host == "[::1]")))) return false;
        origin = uri.GetLeftPart(UriPartial.Authority);
        return true;
    }

    internal static bool Matches(string url, string site)
    {
        Uri uri;
        return Uri.TryCreate(url, UriKind.Absolute, out uri) && uri.UserInfo == "" &&
            String.Equals(site, uri.GetLeftPart(UriPartial.Authority), StringComparison.OrdinalIgnoreCase);
    }
}

class Desktop : Form
{
    // Native chrome is reserved for the active origin. Settings are a separate
    // local-only WebView so a lobby page cannot submit a site or install files.
    protected readonly WebView2 Browser = new WebView2();
    protected CoreWebView2 Core { get { return Browser.CoreWebView2; } }

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr window, int property, ref int value, int size);

    internal Desktop(string title, int width, int height)
    {
        BackColor = Color.FromArgb(10, 20, 19);
        ForeColor = Color.FromArgb(193, 250, 97);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Text = title;
        float scale;
        using (var g = CreateGraphics()) scale = g.DpiX / 96f;
        var bounds = Screen.FromPoint(Cursor.Position).WorkingArea;
        ClientSize = new Size(Math.Min((int)(width * scale), bounds.Width - 30),
                              Math.Min((int)(height * scale), bounds.Height - 64));
        StartPosition = FormStartPosition.CenterScreen;
        Browser.DefaultBackgroundColor = BackColor;
        Browser.Dock = DockStyle.Fill;
        Controls.Add(Browser);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int dark = 1, ink = 0x13140a;
        DwmSetWindowAttribute(Handle, 20, ref dark, 4);
        DwmSetWindowAttribute(Handle, 35, ref ink, 4);
    }

    internal static void Start(string loader)
    {
        CoreWebView2Environment.SetLoaderDllFolderPath(loader);
        try { CoreWebView2Environment.GetAvailableBrowserVersionString(); }
        catch(WebView2RuntimeNotFoundException)
        {
            if (MessageBox.Show("需要 Microsoft Edge WebView2 运行时。打开微软下载页？",
                "AlexB", MessageBoxButtons.YesNo) == DialogResult.Yes)
                Process.Start("https://developer.microsoft.com/microsoft-edge/webview2/");
            return;
        }
        bool install = !String.Equals(Application.ExecutablePath, AlexB.Installed,
                                     StringComparison.OrdinalIgnoreCase);
        string site = null;
        if (File.Exists(AlexB.SiteFile))
            AlexB.TrySite(File.ReadAllText(AlexB.SiteFile).Trim(), out site);
        if (site == "https://selfhost.example.invalid:18443") site = AlexB.Cloud;
        string profile = Path.Combine(AlexB.Folder, "Profile");
        if (install || site == null || (ModifierKeys & Keys.Shift) != 0)
        {
            using (var picker = new SitePicker(profile, site, install, ""))
            {
                if (picker.ShowDialog() != DialogResult.OK) return;
                site = picker.Selection;
            }
        }
        if (install)
        {
            SaveShortcut(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));
            Process.Start(AlexB.Installed);
            return;
        }
        Application.Run(new Lobby(profile, site));
    }

    internal static void SaveShortcut(string desktop)
    {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link = shell.CreateShortcut(Path.Combine(desktop, "AlexB.lnk"));
        link.TargetPath = AlexB.Installed;
        link.WorkingDirectory = AlexB.Folder;
        link.IconLocation = AlexB.Installed + ",0";
        link.Save();
    }
}

class SitePicker : Desktop
{
    internal string Selection;
    readonly string profile, previous, notice;
    readonly bool install;

    internal SitePicker(string profile, string previous, bool install, string notice)
        : base(install ? "安装 AlexB" : "AlexB   /   切换站点", 614, 552)
    {
        this.profile = profile;
        this.previous = previous;
        this.install = install;
        this.notice = notice;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed) return;
            await Browser.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            Core.Settings.AreDevToolsEnabled = false;
            Core.Settings.AreDefaultContextMenusEnabled = false;
            Core.Settings.AreHostObjectsAllowed = false;
            bool initialDocument = true;
            Core.NavigationStarting += (s,a) => { a.Cancel = !initialDocument; initialDocument = false; };
            Core.NewWindowRequested += (s,a) => { a.Handled = true; };
            Core.WebMessageReceived += Submit;
            var config = new {
                cloud = AlexB.Cloud,
                custom = previous != AlexB.Cloud ? previous : "",
                legacy = install && previous == "http://127.0.0.1:8787",
                install = install,
                upgrade = File.Exists(AlexB.Installed),
                error = notice
            };
            string json = new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(config);
            string html = System.Text.Encoding.UTF8.GetString(AlexB.Resource("settings.html"));
            Core.NavigateToString(html.Replace("/*configuration*/{}", json.Replace("<","\\u003c")));
        }
        catch(Exception ex)
        {
            if (IsDisposed) return;
            MessageBox.Show("站点选择器加载失败。\n" + ex.Message, "AlexB");
            Close();
        }
    }

    void Submit(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (e.Source != "about:blank" || Core.Source != "about:blank" || Selection != null) return;
        string site;
        if (!AlexB.TrySite(e.TryGetWebMessageAsString(), out site))
        {
            Core.PostWebMessageAsString("请使用 HTTPS 站点或本机地址，不含路径、账号或查询参数。");
            return;
        }
        try
        {
            if (install)
            {
                File.Copy(Application.ExecutablePath, AlexB.Installed, true);
                if (File.Exists(AlexB.SiteFile))
                    File.Copy(AlexB.SiteFile, AlexB.SiteFile + ".bak", true);
            }
            File.WriteAllText(AlexB.SiteFile, site);
        }
        catch (IOException)
        {
            Core.PostWebMessageAsString(install ? "请先退出旧版 AlexB，再重试安装。" : "无法保存站点，请检查用户目录。");
            return;
        }
        catch (UnauthorizedAccessException)
        {
            Core.PostWebMessageAsString("请检查当前用户目录的写入权限。");
            return;
        }
        Selection = site;
        BeginInvoke(new Action(() => { DialogResult = DialogResult.OK; Close(); }));
    }
}

partial class Lobby : Desktop
{
    partial void ConfigureFixture(CoreWebView2Environment environment);
    readonly string profile;
    string site;
    bool picking;

    internal Lobby(string profile, string site) : base("AlexB   /   正在连接", 1400, 900)
    {
        this.profile = profile;
        this.site = site;
        FormClosed += (s,e) => StopWire();
        MinimumSize = new Size(410, 490);
        Browser.KeyDown += (s,e) => {
            if (e.Control && e.KeyCode == Keys.Oemcomma)
            {
                e.Handled = true;
                ShowSettings("");
            }
        };
    }

    internal static bool Pinned(string request, X509Certificate2 presented, DateTime now)
    {
        // The build verifies the certificate SAN matches the expected cloud IP.
        return AlexB.Matches(request, AlexB.Cloud) &&
            presented.NotBefore <= now && now <= presented.NotAfter &&
            presented.RawData.SequenceEqual(AlexB.Resource("alexb.der"));
    }

    internal void CheckCertificate(object sender, CoreWebView2ServerCertificateErrorDetectedEventArgs e)
    {
        e.Action = CoreWebView2ServerCertificateErrorAction.Cancel;
        if (site != AlexB.Cloud || e.ErrorStatus != CoreWebView2WebErrorStatus.CertificateIsInvalid)
            return;
        using (var certificate = e.ServerCertificate.ToX509Certificate2())
        {
            if (Pinned(e.RequestUri, certificate, DateTime.Now))
                e.Action = CoreWebView2ServerCertificateErrorAction.AlwaysAllow;
        }
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed) return;
            await Browser.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            Core.Settings.UserAgent += " AlexB/2.7 Windows";
            Core.Settings.AreHostObjectsAllowed = false;
            Core.Settings.IsWebMessageEnabled = true;
            Core.WebMessageReceived += WireMessage;
            Core.Settings.IsBuiltInErrorPageEnabled = false;
            Core.ServerCertificateErrorDetected += CheckCertificate;
            Core.NavigationStarting += (s,a) => {
                if (AlexB.Matches(a.Uri, site)) return;
                a.Cancel = true;
                External(a.Uri, a.IsUserInitiated);
            };
            Core.NewWindowRequested += (s,a) => {
                a.Handled = true;
                if (a.IsUserInitiated && AlexB.Matches(a.Uri, site)) Core.Navigate(a.Uri);
                else External(a.Uri, a.IsUserInitiated);
            };
            Core.NavigationCompleted += (s,a) => {
                if (a.IsSuccess || a.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled ||
                    a.WebErrorStatus == CoreWebView2WebErrorStatus.ConnectionAborted) return;
                ShowSettings("无法连接所选站点，请检查网络、地址与证书。");
            };
            ConfigureFixture(environment);
            Connect();
        }
        catch(Exception ex)
        {
            if (IsDisposed) return;
            MessageBox.Show("大厅加载失败。\n" + ex.Message, "AlexB");
            Close();
        }
    }

    void Connect()
    {
        StopWire();
        Text = "AlexB 对战平台    /    " + (site == AlexB.Cloud ? "云端大厅    ·    " : "") +
               new Uri(site).Authority + "    /    切换站点  Ctrl + ,";
        Core.Navigate(site);
    }

    void External(string value, bool initiated)
    {
        if (value == "alexb://settings" || value == "alexb://settings/")
        {
            ShowSettings("");
            return;
        }
        Uri uri;
        if (!initiated || !Uri.TryCreate(value, UriKind.Absolute, out uri) ||
            uri.Scheme != "https" || uri.UserInfo.Length != 0) return;
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) { MessageBox.Show("无法打开默认浏览器，请手动复制链接。"); }
    }

    void ShowSettings(string notice)
    {
        if (picking) return;
        picking = true;
        // WebView2 does not support nested modal loops inside event callbacks.
        BeginInvoke(new Action(() => {
            using (var picker = new SitePicker(profile, site, false, notice))
            {
                if (picker.ShowDialog(this) == DialogResult.OK)
                {
                    site = picker.Selection;
                    Connect();
                }
                else if (notice != "") Close();
            }
            picking = false;
        }));
    }
}






