package app.alexb.lobby;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.net.VpnService;
import com.wireguard.crypto.KeyPair;
import org.json.JSONObject;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JsPromptResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.net.HttpURLConnection;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;
import static android.view.ViewGroup.LayoutParams.WRAP_CONTENT;

public final class Main extends Activity {
    private static final int INK = 0xff0a1413;
    private static final int PANEL = 0xff13221f;
    private static final int ACCENT = 0xffc1fa61;
    private static final int TEXT = 0xfff5faf5;
    private static final int MUTED = 0xffadbfba;
    private static final int SAVE_FILE = 41;
    private static final int PICK_IMAGE = 42;
    private ValueCallback<Uri[]> imageCallback;
    private WebView imageWeb;
    private String imageSite;
    private boolean imagePicking;
    private SharedPreferences prefs;
    private FrameLayout frame;
    private WebView web;
    private Dialog dialog;
    private View cover;
    private String site, download;
    private boolean loading;
    private final Runnable timeout = () -> {
        if (loading) offline("站点响应超时，请检查网络或切换站点。");
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getPreferences(MODE_PRIVATE);
        site = Site.parse(prefs.getString("site", ""));
        if (state != null) download = state.getString("download");

        frame = new FrameLayout(this);
        frame.setBackgroundColor(INK);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(frame);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::navigateBack);
        }
        if (site == null) {
            frame.post(() -> { showSettings(); if (dialog != null) dialog.setCancelable(false); });
        } else connect();
    }

    private void connect() {
        disposeWeb();
        showLoading();
        web = new WebView(this);
        web.setBackgroundColor(INK);
        frame.addView(web, 0, new FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setUserAgentString(settings.getUserAgentString() + " AlexB/1.2 Android AlexBCap/11");
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebChromeClient(new Chrome());
        web.setWebViewClient(new LobbyClient());
        web.setDownloadListener((url, ua, disposition, type, size) -> {
            if (Site.fileName(site, url) != null) chooseDestination(url);
            else if (Site.web(Uri.parse(url).getScheme())) openExternal(Uri.parse(url));
        });
        web.loadUrl(site + "/");
    }

    private final class LobbyClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (view != web || !request.isForMainFrame()) return true;
            Uri uri = request.getUrl();
            String url = uri.toString();
            if ("alexb://settings".equals(url) && Site.same(site, view.getUrl())) {
                showSettings();
                return true;
            }
            if (!Site.web(uri.getScheme())) return true;
            if (!Site.same(site, url)) {
                if (request.hasGesture()) openExternal(uri);
                else new AlertDialog.Builder(Main.this)
                        .setTitle("在浏览器中打开？").setMessage(uri.getHost())
                        .setNegativeButton("取消", null)
                        .setPositiveButton("打开", (d, w) -> openExternal(uri)).show();
                return true;
            }
            if (Site.fileName(site, url) != null) {
                chooseDestination(url);
                return true;
            }
            return false;
        }

        @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
            if (view == web) finishImageSelection(null);
            if (view == web && !loading && Site.same(site, url)) showLoading();
        }

        @Override public void onPageCommitVisible(WebView view, String url) {
            if (view != web || !loading || !Site.same(site, url)) return;
            loading = false;
            frame.removeCallbacks(timeout);
            if (cover != null) frame.removeView(cover);
            cover = null;
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (view == web && req.isForMainFrame()) {
                offline(err.getErrorCode() == ERROR_FAILED_SSL_HANDSHAKE
                        ? "站点证书校验失败。请联系服主核对证书和设备时间。"
                        : "请检查网络和站点地址，然后重新连接。");
            }
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse res) {
            if (view == web && req.isForMainFrame())
                offline("站点暂时无法提供服务（HTTP " + res.getStatusCode() + "）。");
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view == web) {
                disposeWeb();
                offline("页面进程已关闭，请重新连接。");
            }
            return true;
        }
    }

    private static final int REQUEST_VPN=49;
    private String pendingRequest;
    private void wireReply(String id,String result,String error){
        if(web==null||site==null||!Site.same(site,web.getUrl()))return;
        web.evaluateJavascript("window.alexbWireReply && window.alexbWireReply({id:"+JSONObject.quote(id)+",result:"+JSONObject.quote(result)+",error:"+JSONObject.quote(error)+"})",null);
    }
    private void prepareKey(String id){
        GameNetwork.next=new KeyPair();
        GameNetwork.failure="";
        wireReply(id,GameNetwork.next.getPublicKey().toHex(),"");
    }
    private void wireCommand(String value){
        String id="";
        try{
            if(value==null||value.length()>1500)return;
            JSONObject msg=new JSONObject(value);
            id=msg.getString("id");
            switch(msg.getString("cmd")){
                case "prepare":
                    GameNetwork.stop();
                    Intent permission=VpnService.prepare(this);
                    if(permission!=null){pendingRequest=id;startActivityForResult(permission,REQUEST_VPN);}
                    else prepareKey(id);
                    return;
                case "start":
                    if(GameNetwork.next==null||!GameNetwork.next.getPublicKey().toHex().equals(msg.getString("key")))throw new IllegalStateException();
                    if(!msg.getString("protocol").matches("TCP|UDP|TCP\\+UDP") || msg.getInt("port")<1 || msg.getInt("port")>65535)throw new IllegalArgumentException();
                    if(msg.optString("lanMode").equals("bedrock")&&!msg.getString("protocol").contains("UDP"))throw new IllegalArgumentException();
                    if(msg.optBoolean("mesh")||msg.getInt("slot")==2){
                        final String selected=site;
                        final String request=id;
                        final KeyPair pair=GameNetwork.next;
                        String mode=msg.optString("lanMode"),group=msg.optString("lanGroup");
                        int port=msg.optInt("lanPort");
                        String lan=RoomLan.allowed(mode,group,port,msg.getInt("port"))
                            ? "\n仅在同房转发 UDP 搜房数据，"+(group.isEmpty()?"广播":group)+" 端口 "+port+"。"
                            : msg.optBoolean("mindustry")?"\n转发像素工厂组播搜房请求。":"";
                        if(mode.equals("bedrock")&&port!=msg.getInt("port"))lan+="\n搜房请求将送至本机 UDP "+msg.getInt("port")+"。";
                        new AlertDialog.Builder(this).setTitle("确认共享游戏端口")
                            .setMessage(site+"\n允许同房成员连接本机的 "+msg.getString("protocol")+" "+msg.getInt("port")+" 端口？"+lan+"\n请确认这些端口仅用于游戏。")
                            .setOnCancelListener(d->wireReply(request,"","已取消共享"))
                            .setNegativeButton("取消",(d,w)->wireReply(request,"","已取消共享"))
                            .setPositiveButton("允许",(d,w)->{
                                if(pair!=GameNetwork.next||!selected.equals(site)||web==null||!Site.same(site,web.getUrl()))return;
                                try{
                                    startForegroundService(new Intent(this,GameNetwork.class).putExtra("site",site).putExtra("settings",value));
                                    wireReply(request,"ready","");
                                }catch(RuntimeException ex){wireReply(request,"","无法启动游戏专网，请重试");}
                            }).show();
                        return;
                    }
                    startForegroundService(new Intent(this,GameNetwork.class).putExtra("site",site).putExtra("settings",value));
                    wireReply(id,"ready","");return;
                case "health": wireReply(id,GameNetwork.health(),"");return;
                case "discovery":
                    wireReply(id,GameNetwork.discoveryStatus(),"");return;
                case "status":
                    wireReply(id,GameNetwork.active,GameNetwork.failure);return;
                case "stop":
                    pendingRequest=null;GameNetwork.next=null;GameNetwork.stop();return;
            }
        }catch(Exception|LinkageError ex){wireReply(id,"","专网启动失败，请确认系统支持 VPN");}
    }
    private final class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                   FileChooserParams params) {
            if (view != web || site == null || !Site.same(site, view.getUrl()) || imagePicking) {
                callback.onReceiveValue(null);
                return true;
            }
            imageCallback = callback;
            imageWeb = view;
            imageSite = site;
            imagePicking = true;
            try {
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("image/*")
                        .putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"image/png", "image/jpeg", "image/webp"})
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false), PICK_IMAGE);
            } catch (android.content.ActivityNotFoundException e) {
                imagePicking = false;
                finishImageSelection(null);
                notifyUser("未找到图片选择器");
            }
            return true;
        }

        @Override public boolean onJsPrompt(WebView view, String url, String message, String value,
                                            JsPromptResult result) {
            if("alexb-wire".equals(message)&&view==web&&site!=null&&Site.same(site,url)&&Site.same(site,view.getUrl())){
                result.confirm("ok");
                view.post(()->{if(view==web&&site!=null&&Site.same(site,url)&&Site.same(site,view.getUrl()))wireCommand(value);});
                return true;
            }
            if (view != web || site==null || !Site.same(site, url) || !message.contains("复制") || value == null)
                return false;
            TextView content = text(value, 16, TEXT, false);
            content.setTextIsSelectable(true);
            content.setPadding(dp(24), dp(12), dp(24), dp(8));
            new AlertDialog.Builder(Main.this).setTitle("复制内容").setView(content)
                    .setOnCancelListener(d -> result.cancel())
                    .setNegativeButton("取消", (d, w) -> result.cancel())
                    .setPositiveButton("复制", (d, w) -> {
                        getSystemService(ClipboardManager.class).setPrimaryClip(
                                ClipData.newPlainText("AlexB", value));
                        if (Build.VERSION.SDK_INT < 33) notifyUser("已复制");
                        result.confirm(value);
                    }).show();
            return true;
        }
    }

    private void openExternal(Uri uri) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (android.content.ActivityNotFoundException e) { notifyUser("未找到浏览器，请复制链接。"); }
    }

    // The system picker grants access to just the selected file. No storage permission is needed.
    private void chooseDestination(String url) {
        String name = Site.fileName(site, url);
        if (name == null || download != null) return;
        download = url;
        try {
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/octet-stream")
                    .putExtra(Intent.EXTRA_TITLE, name), SAVE_FILE);
        } catch (android.content.ActivityNotFoundException e) {
            download = null;
            notifyUser("未找到文件选择器");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_IMAGE) {
            imagePicking = false;
            Uri selected = result == RESULT_OK && data != null ? data.getData() : null;
            if (selected != null) {
                try {
                    String type = getContentResolver().getType(selected);
                    if (!"content".equals(selected.getScheme()) ||
                            !("image/png".equals(type) || "image/jpeg".equals(type) || "image/webp".equals(type))) {
                        selected = null;
                        notifyUser("请选择 PNG、JPEG 或 WebP 图片");
                    }
                } catch (RuntimeException e) {
                    selected = null;
                    notifyUser("无法读取所选图片，请重新选择");
                }
            }
            finishImageSelection(selected);
            return;
        }
        if(request==REQUEST_VPN){
            String id=pendingRequest;pendingRequest=null;
            if(id!=null&&web!=null&&site!=null&&Site.same(site,web.getUrl())){
                if(result==RESULT_OK)prepareKey(id);
                else wireReply(id,"","未授权 VPN，可重新连接或使用直连房间");
            }
            return;
        }
        if (request != SAVE_FILE) return;
        String source = download;
        download = null;
        if (Site.fileName(site, source) == null || result != RESULT_OK || data == null || data.getData() == null) return;
        Uri target = data.getData();
        notifyUser("正在下载");
        new Thread(() -> save(source, target), "AlexB-download").start();
    }

    private void save(String source, Uri target) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(source).openConnection();
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(30000);
            connection.setInstanceFollowRedirects(false);
            if (connection.getResponseCode() != 200) throw new java.io.IOException();
            try (InputStream in = connection.getInputStream();
                 OutputStream out = getContentResolver().openOutputStream(target, "wt")) {
                byte[] buffer = new byte[32768];
                int size;
                long total = 0;
                while ((size = in.read(buffer)) >= 0) {
                    out.write(buffer, 0, size);
                    total += size;
                }
                long expected = connection.getContentLengthLong();
                if (total == 0 || (expected >= 0 && expected != total)) throw new java.io.IOException();
            }
            runOnUiThread(() -> notifyUser("安装包已保存"));
        } catch (Exception e) {
            runOnUiThread(() -> notifyUser("下载失败，请重新下载"));
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    @Override public void onBackPressed() { navigateBack(); }

    private void navigateBack() {
        if (dialog != null && dialog.isShowing()) {
            if(site==null) finish(); else dialog.dismiss();
            return;
        }
        if (cover != null || web == null) { siteMenu(); return; }
        WebView current = web;
        current.evaluateJavascript("typeof window.alexbBack==='function' && window.alexbBack()", handled -> {
            if (current != web || "true".equals(handled) || isFinishing()) return;
            if (current.canGoBack()) current.goBack();
            else siteMenu();
        });
    }

    private void siteMenu() {
        LinearLayout sheet = panel("AlexB · V1.2", site);
        add(sheet, action("返回桌面", true, v -> {
            dialog.dismiss();
            moveTaskToBack(true);
        }), 24);
        add(sheet, action("切换站点", false, v -> {
            dialog.dismiss();
            showSettings();
        }), 8);
        showDialog(sheet);
    }

    private void showSettings() {
        LinearLayout sheet = panel("连接站点 · V1.2", "支持 HTTP 和 HTTPS。HTTP 会明文传输密码和登录凭据，仅限可信网络使用。公网推荐 HTTPS。");
        EditText input = new EditText(this);
        input.setTextColor(TEXT);
        input.setTextSize(16);
        input.setText(Site.settingValue(site));
        input.setHint("http://play.example.com 或 https://play.example.com");
        input.setHintTextColor(MUTED);
        input.setSingleLine();
        input.setSelectAllOnFocus(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setBackgroundTintList(ColorStateList.valueOf(ACCENT));
        add(sheet, input, 16);
        add(sheet, action("连接大厅", true, v -> {
            String address = Site.parse(input.getText().toString());
            if (address == null) {
                input.setError("请填写 HTTP 或 HTTPS 站点地址，可含端口，请去掉路径");
                return;
            }
            GameNetwork.next=null;
            site = address;
            GameNetwork.stop();
            pendingRequest=null;
            prefs.edit().putString("site", site).apply();
            dialog.dismiss();
            connect();
        }), 16);
        showDialog(sheet);
    }

    private void showLoading() {
        loading = true;
        LinearLayout status = panel("AlexB", "正在连接大厅");
        ProgressBar progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminateTintList(ColorStateList.valueOf(ACCENT));
        progress.setIndeterminate(true);
        add(status, progress, 20);
        showCover(status);
        frame.removeCallbacks(timeout);
        frame.postDelayed(timeout, 22000);
    }

    private void offline(String reason) {
        loading = false;
        frame.removeCallbacks(timeout);
        LinearLayout status = panel("无法连接大厅", reason);
        TextView address = text(site, 14, ACCENT, false);
        address.setTextIsSelectable(true);
        add(status, address, 12);
        add(status, action("重新连接", true, v -> connect()), 24);
        add(status, action("切换站点", false, v -> showSettings()), 8);
        showCover(status);
    }

    private void showCover(LinearLayout content) {
        if (cover != null) frame.removeView(cover);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(INK);
        scroll.setFillViewport(true);
        scroll.addView(content);
        cover = scroll;
        frame.addView(cover, MATCH_PARENT, MATCH_PARENT);
    }

    private void showDialog(LinearLayout content) {
        if (dialog != null) dialog.dismiss();
        dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        content.setBackground(rounded(PANEL, 22));
        Button close = action("×", false, v -> { if(site==null) finish(); else dialog.dismiss(); });
        close.setTextSize(22);
        close.setMinHeight(dp(44));
        close.setContentDescription("关闭");
        close.setPadding(0, 0, 0, 0);
        ((LinearLayout) content.getChildAt(0)).addView(close, dp(44), dp(44));
        ScrollView scroll = new ScrollView(this);
        scroll.addView(content);
        dialog.setContentView(scroll);
        dialog.setCanceledOnTouchOutside(site != null);
        dialog.show();
        Window window = dialog.getWindow();
        window.setBackgroundDrawable(new ColorDrawable(0));
        window.setDimAmount(0.7f);
        window.setLayout(Math.min(dp(430), frame.getWidth() - dp(32)), WRAP_CONTENT);
    }

    private LinearLayout panel(String title, String detail) {
        boolean compact = getResources().getConfiguration().screenHeightDp < 460;
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER_VERTICAL);
        int pad = compact ? dp(12) : dp(22);
        panel.setPadding(dp(22), pad, dp(22), pad);
        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        ImageView mark = new ImageView(this);
        mark.setImageResource(R.drawable.badge);
        header.addView(mark, dp(62), dp(62));
        mark.setTranslationX(-dp(14));
        TextView heading = text(title, compact ? 22 : 24, TEXT, true);
        heading.setTranslationX(-dp(6));
        header.addView(heading, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1));
        add(panel, header, 0);
        add(panel, text(detail, 15, MUTED, false), compact ? 0 : 8);
        return panel;
    }

    private TextView text(String label, int size, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextColor(color);
        t.setTextSize(size);
        t.setLineSpacing(dp(3), 1);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private GradientDrawable rounded(int color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(radius));
        return shape;
    }

    private Button action(String label, boolean primary, View.OnClickListener tap) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setTextSize(16);
        button.setMinHeight(dp(52));
        button.setStateListAnimator(null);
        button.setBackgroundTintList(null);
        button.setTextColor(primary ? INK : TEXT);
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(0x332c7965),
                rounded(primary ? ACCENT : 0xff223531, 15), null));
        button.setOnClickListener(tap);
        return button;
    }

    private void add(LinearLayout container, View child, int spacing) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT);
        params.topMargin = dp(spacing);
        container.addView(child, params);
    }

    private int dp(int size) { return Math.round(size * getResources().getDisplayMetrics().density); }
    private void notifyUser(String message) { Toast.makeText(this, message, Toast.LENGTH_SHORT).show(); }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putString("download", download);
    }

    @Override protected void onPause() {
        GameNetwork.leavingLobby();
        if (web != null) web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        GameNetwork.clientOpen = true;
        if (web != null) web.onResume();
    }

    private void disposeWeb() {
        finishImageSelection(null);
        if (web == null) return;
        WebView previous = web;
        web = null;
        frame.removeView(previous);
        previous.destroy();
    }

    private void finishImageSelection(Uri selected) {
        ValueCallback<Uri[]> callback = imageCallback;
        boolean trusted = imageWeb == web && imageSite != null && imageSite.equals(site)
                && web != null && Site.same(site, web.getUrl());
        imageCallback = null;
        imageWeb = null;
        imageSite = null;
        if (callback != null) callback.onReceiveValue(trusted && selected != null ? new Uri[] {selected} : null);
    }

    @Override protected void onDestroy() {
        if (isFinishing()) GameNetwork.clientOpen = false;
        frame.removeCallbacks(timeout);
        if (dialog != null) dialog.dismiss();
        disposeWeb();
        super.onDestroy();
    }
}
